# 声轨 · Soundtrack

仿照 [musicdl](https://github.com/CharlesPikachu/musicdl) 的 Web 音乐播放器界面，提供**纯静态网页（GitHub Pages）**与 **Tauri 桌面应用**两种使用方式。

## 功能

- 深色「录音棚」主题界面、响应式布局、逐条浮现的搜索结果
- 底部播放器：上一首 / 播放暂停 / 下一首、进度拖动、音量、Web Audio 实时频谱
- 同步歌词面板（连接 musicdl 后端时）、下载列表抽屉、快捷键（空格播放/暂停，`Alt+←/→` 切歌）
- 两种数据模式：
  - **纯前端模式（默认）**：直连 iTunes 公开搜索 API（支持 CORS），提供约 30 秒试听与封面，可选 TW / HK / US / JP / CN 曲库，无需后端；公开试听源不提供歌词。
  - **musicdl 后端模式**：在右上角「设置」中填入后端地址（如 `http://127.0.0.1:5000`），即可使用 `musicdl` 解析的完整曲目播放、下载与同步歌词。本仓库已附带 `app.py`（已开启 CORS）。

> 说明：浏览器受跨域与平台签名限制，纯前端无法直接调用网易云、QQ、咪咕等平台的完整曲目接口；这也是默认使用公开试听 API 的原因。本工具仅供学习研究，请尊重版权与各平台条款。

## 目录结构

```
index.html                    页面结构
style.css                     样式
app.js                        搜索 / 播放 / 下载 / 歌词 / 设置逻辑
app.py                        Flask + musicdl 本地后端（监听 127.0.0.1:5000，已开启 CORS）
desktop/                      Tauri 桌面应用
  package.json
  sync-frontend.mjs           将根目录前端同步到 desktop/dist
  src-tauri/                  Rust 启动器：自动拉起 app.py 并打开窗口
.github/workflows/deploy.yml  GitHub Pages 自动部署 workflow
README.md
```

## 部署到 GitHub Pages

把本仓库推送到 GitHub（默认分支 `main` 或 `master`），然后：

1. 打开仓库 **Settings → Pages → Build and deployment**
2. **Source** 选择 **GitHub Actions**
3. 推送任意提交即自动触发 `.github/workflows/deploy.yml`，也可在 Actions 手动运行 `Deploy to GitHub Pages`
4. 访问 `https://<用户名>.github.io/<仓库名>/`

页面资源全部使用相对路径，项目站点与自定义域名均可直接使用。

## 本地预览与后端

静态页建议用 HTTP 服务器打开（不要用 `file://` 直接双击）：

```bash
python -m http.server 8000
# 浏览器打开 http://127.0.0.1:8000
```

如需完整曲目，先准备 Python 3 环境并安装 `musicdl` 与 `flask`（在 CharlesPikachu/musicdl 仓库根目录执行 `pip install .`，再 `pip install flask`；也可直接 `pip install musicdl flask`），然后运行本仓库的后端：

```bash
python app.py
# 监听 http://127.0.0.1:5000
```

再在页面右上角「设置」填入 `http://127.0.0.1:5000` 并保存。注意：从 `https://` 的 GitHub Pages 页面访问 `http://127.0.0.1:5000` 会被浏览器混合内容策略拦截，因此后端模式请使用本地打开的静态页或 Tauri 桌面应用。

## Tauri 桌面应用

`desktop/` 是一个 Tauri v2 应用，复用同一套前端页面，并在启动时自动运行 `app.py`、等待 5000 端口就绪后打开窗口（通过 `index.html?backend=http://127.0.0.1:5000` 自动连接后端），关闭窗口时自动结束后端进程。下载目录位于系统本地应用数据目录，无需手动配置。

前置条件：Node.js 18+、Rust（rustup / cargo）、Python 3 且已安装 `musicdl` 与 `flask`。若 Python 不在 PATH 中，可设置环境变量 `MUSICDL_PYTHON` 指向 python 可执行文件。

```bash
cd desktop
npm install
npm run tauri dev     # 开发模式
npm run tauri build   # 构建安装包（输出在 src-tauri/target/release/bundle/）
```
