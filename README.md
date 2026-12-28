# 声轨 · Soundtrack

仿照 [musicdl](https://github.com/CharlesPikachu/musicdl) 的 Web 音乐播放器界面，提供**在线试听版（GitHub Pages）**与**本地完整版（下载仓库运行 `app.py`）**。

## 功能

- 深色「录音棚」主题界面、响应式布局、逐条浮现的搜索结果
- 底部播放器：上一首 / 播放暂停 / 下一首、进度拖动、音量、Web Audio 实时频谱
- 下载列表抽屉、快捷键（空格播放/暂停，`Alt+←/→` 切歌）
- **在线试听版（GitHub Pages）**：纯前端直连 iTunes 公开搜索 API，提供约 30 秒试听与封面，可选 TW / HK / US / JP / CN 曲库，无需后端。
- **本地完整版（下载仓库运行 `app.py`）**：由 `musicdl` 解析咪咕、网易云、酷我、QQ 四个平台的真实音频直链，支持完整曲目播放、下载与同步歌词，打开页面即自动启用，无需任何配置。

> 说明：浏览器受跨域与平台签名限制，纯前端无法直接调用网易云、QQ、咪咕等平台的完整曲目接口，因此在线版仅提供 30 秒试听；完整体验请下载仓库本地运行。本工具仅供学习研究，请尊重版权与各平台条款。

## 目录结构

```
index.html                    页面结构
style.css                     样式
app.js                        搜索 / 播放 / 下载 / 歌词 / 设置逻辑
app.py                        Flask + musicdl 本地服务（监听 127.0.0.1:5000，已开启 CORS）
.github/workflows/deploy.yml  GitHub Pages 自动部署 workflow
README.md
```

## 体验完整歌曲（下载仓库）

下载本仓库到本机，准备 Python 3 环境并安装 `musicdl` 与 `flask`（在 CharlesPikachu/musicdl 仓库根目录执行 `pip install .`，再 `pip install flask`；也可直接 `pip install musicdl flask`），然后运行：

```bash
python app.py
# 监听 http://127.0.0.1:5000
```

浏览器打开 `http://127.0.0.1:5000` 即自动启用完整曲目体验：顶部可切换咪咕、网易云、酷我、QQ 四个音乐源，支持完整播放、下载与同步歌词。无需在页面填写任何后端地址。

## 部署到 GitHub Pages

把本仓库推送到 GitHub（默认分支 `main` 或 `master`），然后：

1. 打开仓库 **Settings → Pages → Build and deployment**
2. **Source** 选择 **GitHub Actions**
3. 推送任意提交即自动触发 `.github/workflows/deploy.yml`，也可在 Actions 手动运行 `Deploy to GitHub Pages`
4. 访问 `https://<用户名>.github.io/<仓库名>/`

页面资源全部使用相对路径，项目站点与自定义域名均可直接使用；部署出的页面固定为纯前端 30 秒试听版。
