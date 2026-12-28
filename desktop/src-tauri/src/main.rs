#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

const PORT: u16 = 5000;
const BACKEND_URL: &str = "http://127.0.0.1:5000";

struct Backend(Mutex<Child>);

impl Drop for Backend {
    fn drop(&mut self) {
        if let Ok(mut child) = self.0.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn python_command() -> Option<(String, Vec<String>)> {
    if let Ok(p) = std::env::var("MUSICDL_PYTHON") {
        if !p.trim().is_empty() {
            return Some((p, vec![]));
        }
    }
    for name in ["python", "python3"] {
        if Command::new(name)
            .args(["-c", "import sys"])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
        {
            return Some((name.to_string(), vec![]));
        }
    }
    if Command::new("py")
        .args(["-3", "-c", "import sys"])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return Some(("py".to_string(), vec!["-3".to_string()]));
    }
    None
}

fn wait_for_port(port: u16, timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            return true;
        }
        thread::sleep(Duration::from_millis(200));
    }
    false
}

fn locate_app_py(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Ok(dir) = app.path().resource_dir() {
        let p = dir.join("app.py");
        if p.exists() {
            return Some(p);
        }
    }
    let exe = std::env::current_exe().ok()?;
    let mut dir = exe.parent()?;
    for _ in 0..6 {
        let candidate = dir.join("app.py");
        if candidate.exists() {
            return Some(candidate);
        }
        dir = dir.parent()?;
    }
    None
}

fn start_backend(app: &tauri::AppHandle) -> Result<Backend, String> {
    let source = locate_app_py(app).ok_or_else(|| "找不到 app.py".to_string())?;
    let work_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("无法获取本地数据目录: {e}"))?;
    std::fs::create_dir_all(&work_dir).map_err(|e| format!("创建本地数据目录失败: {e}"))?;
    let script = work_dir.join("app.py");
    if source != script {
        std::fs::copy(&source, &script).map_err(|e| format!("复制后端脚本失败: {e}"))?;
    }
    let (prog, extra) = python_command()
        .ok_or_else(|| "未找到 Python 3，请安装或设置 MUSICDL_PYTHON".to_string())?;

    let mut cmd = Command::new(prog);
    cmd.args(&extra)
        .arg(&script)
        .current_dir(&work_dir)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let child = cmd.spawn().map_err(|e| format!("启动后端失败: {e}"))?;
    if !wait_for_port(PORT, Duration::from_secs(20)) {
        return Err(format!("后端未在 20 秒内监听端口 {PORT}，请确认已安装 musicdl"));
    }
    Ok(Backend(Mutex::new(child)))
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            match start_backend(&handle) {
                Ok(backend) => {
                    app.manage(backend);
                    eprintln!("[soundtrack] backend ready at {BACKEND_URL}");
                }
                Err(err) => eprintln!("[soundtrack] backend not started: {err}"),
            }

            let url = format!("index.html?backend={BACKEND_URL}");
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App(url.into()))
                .title("声轨 · Soundtrack")
                .inner_size(1280.0, 820.0)
                .min_inner_size(900.0, 600.0)
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build soundtrack desktop")
        .run(|app: &tauri::AppHandle, event| {
            if let RunEvent::ExitRequested { .. } = event {
                if let Some(backend) = app.try_state::<Backend>() {
                    if let Ok(mut child) = backend.0.lock() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
            }
        });
}
