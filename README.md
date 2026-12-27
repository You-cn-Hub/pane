# Pane

> Pane is a Windows desktop productivity launcher designed to bring apps, files, clipboard history, and personal knowledge together in one elegant workspace.
>
> Pane 是一款面向 Windows 的桌面效率工具，致力于将应用启动、文件中转、剪贴板和个人知识管理整合到一个优雅的桌面工作空间。

![version](https://img.shields.io/badge/version-1.1.0-4ecdc4)
![platform](https://img.shields.io/badge/platform-Windows%20x64-0078d4)
![license](https://img.shields.io/badge/license-MIT-green)

<img src="docs/screenshot.png" alt="Pane screenshot" width="214">

**English** · [中文说明](#中文说明)

## What is Pane?

Pane keeps the programs you use every day in one slim vertical strip docked to the edge of your screen. One click starts or quits a program, one click brings its window to the front, and a built-in file shelf lets you stage files while you switch between windows.

### Implemented today (v1.1.0, `main`)

| Capability | Description |
| --- | --- |
| **One-click start / quit** | The switch on each entry starts or exits that program |
| **Click to bring to front** | No digging through the taskbar — click the icon to switch |
| **Drag to reorder** | Put the programs you use most on top |
| **Visible running state** | A lit entry means the program is running |
| **Minimize to tray** | Clicking × only hides Pane; your programs keep running |
| **File staging shelf** | Drag files in, switch windows, drag them out. Only paths are stored, files are never copied |
| **Edge auto-hide** | The strip tucks itself against the screen edge |
| **Automatic icon extraction** | Add an `.exe` and its icon is extracted in pure JavaScript — no Python, no Pillow |
| **Portable data** | Data lives in `data/` next to the exe; copy the folder and take it with you |
| **Local-first** | Only talks to `127.0.0.1`; no telemetry, nothing is uploaded |
| **Auto-update** | Checks every 3 hours, with a mirror fallback when GitHub is unreachable, and installs only after 15 minutes of keyboard/mouse idle |

Pane manages **any** Windows program — browsers, IDEs, game launchers, local services, batch scripts — not just AI tools.

### In development

- **Pane Next** (`pane-next` branch, preview releases, currently P2.32): a glass desktop Dock, shortcut library, and a reworked file shelf. Preview builds are published as pre-releases; the stable line remains `main`.

### Planned (not implemented yet)

- Clipboard history management
- Obsidian knowledge-base integration
- Plugin extensions
- AI tool management

These are direction, not shipped features. Please do not rely on them yet.

## Demo

A 36-second recording walks through the four core flows: [docs/pane-demo.mp4](docs/pane-demo.mp4)

One-click start/quit → click icon to bring to front → drag to reorder → file staging shelf.

## Install

### Option 1: Installer (recommended)

Download `Pane-Setup-x.x.x.exe` from [Releases](https://github.com/You-cn-Hub/pane/releases) and run it.

- Optional install directory (default `%LOCALAPPDATA%\Programs\Pane`)
- Creates desktop and Start Menu shortcuts named "Pane"
- Launches automatically after install

### Option 2: Portable

Download `Pane-x.x.x-win-x64-portable.zip` from Releases, unzip anywhere, and run `Pane.exe`.

Data is stored in `data/` next to the exe, so moving to another PC is just copying the folder.

## Quick start

1. Launch Pane and click **"+ Add file"** at the bottom right, then pick a program you use often
2. Its icon is extracted automatically and the program appears in the list
3. Flip the switch on the right to start it; flip again to quit
4. Drag entries to reorder them

## Development

Tech stack: **Electron 45 · Node.js 22 · vanilla JavaScript** (no framework, no build step for the app code). Window operations call Win32 directly through [koffi](https://koffi.dev/), so no Python or other runtime is required.

```bash
# Requires Node.js 22+
npm install

# Run in development mode (with DevTools)
npm run dev

# Static check + unit tests
npm run check
npm test

# Build the Windows installer and portable zip into release/
npm run dist
```

### Project layout

```
pane/
├── src/                  Source code
│   ├── main.js           Main process entry (assembly only)
│   ├── modules/          Split by responsibility, dependency-injected
│   │   ├── paths.js      Path constants and portable mode
│   │   ├── plugins.js    Entry CRUD and ordering
│   │   ├── icons.js      Icon extraction (pure JS)
│   │   ├── launcher.js   Start / quit programs
│   │   ├── win32.js      Native window operations (koffi)
│   │   ├── edgehide.js   Edge auto-hide
│   │   ├── winmgr.js     Python locator and winmgr.py bridge
│   │   ├── settings.js   Settings read/write
│   │   ├── logger.js     Logging
│   │   ├── shelf.js      File staging shelf (paths only)
│   │   └── proxy.js      Proxy detection
│   ├── renderer/         Renderer UI
│   └── preload*.js       Preload bridges
├── assets/               Icon assets
├── docs/                 Documentation and demo media
├── scripts/              Build and release scripts
├── test/                 Unit tests
├── winmgr.py             Window-management helper
└── package.json
```

## Roadmap

- **Now (`main`, v1.1.x):** stability fixes for window show/hide, tray restore, and the update channel.
- **Next (`pane-next` preview, P2.32):** glass Dock, shortcut library, reworked file shelf — promoted to `main` only after it passes the same manual test bar as the stable line.
- **Later (planned):** clipboard history, Obsidian integration, plugin extensions, AI tool management.

## Changelog

See [CHANGELOG.md](CHANGELOG.md). Release process: bump `version` in `package.json`, tag, and push — GitHub Actions builds the Windows packages and uploads them to Releases.

```bash
git tag v1.1.0
git push origin v1.1.0
```

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first — in particular, run `npm test` before submitting, and do not add runtime dependencies without discussing it in an issue.

## License

[MIT](LICENSE) © You-cn-Hub

---

<a id="中文说明"></a>

## 中文说明

桌面上常年开着一堆程序——聊天工具、笔记、代码编辑器、本地服务、脚本面板。它们散落在任务栏和桌面图标之间，每次切换都要找一遍。

**Pane** 把这些程序收成一条窄窄的竖向条，贴在屏幕边缘：

| 能力 | 说明 |
| --- | --- |
| **一键开关** | 每个条目右侧的开关直接控制那个程序的启动与退出 |
| **点击唤到前台** | 不用在任务栏里翻，点图标就切过去 |
| **拖动排序** | 常用的排上面，顺序自己定 |
| **运行状态可见** | 哪条亮着就是它在跑，一眼看清谁在占资源 |
| **收进托盘** | 点 × 只是藏起来，程序继续跑 |
| **文件中转架** | 文件拖进来暂存，切到别的窗口再拖出去；只记路径，不复制文件 |
| **贴边自动收起** | 浮条自动收进屏幕边缘 |
| **图标自动提取** | 加一个 exe 就完事，不用手动找图标文件。纯 JS 实现（自己解析 `.ico` 与 PE 资源表），不依赖 Python，也不依赖 Pillow |
| **便携运行** | 数据存在 exe 旁边的 `data/`，整个文件夹拷走就能用 |
| **零运行时依赖** | 窗口操作通过 koffi 直调 Win32，**不需要安装 Python 或任何运行时** |
| **本地优先** | 只访问 `127.0.0.1`，不联网、不上报任何数据 |
| **数据安全** | 配置原子写入 + 自动备份，断电或强杀不会写坏 |
| **自动更新** | 每 3 小时查一次。GitHub 直连不通时自动改走 API + 镜像下载；下好后等你键鼠闲置 15 分钟才静默安装，不会打断你正在做的事 |
| **单实例** | 重复启动不会开出第二个，已有的会被唤到前台 |

**不限于是 AI 工具**——它管理的是任意 Windows 程序：浏览器、IDE、游戏启动器、本地服务、批处理脚本都行。

### 开发中与规划中

- **开发中**：Pane Next（`pane-next` 分支，预览版发布，当前 P2.32）——玻璃桌面 Dock、快捷方式库、重做的文件中转架。稳定线仍是 `main`。
- **规划中（尚未实现）**：剪贴板管理、Obsidian 知识库集成、插件扩展、AI 工具管理。这些是方向，不是已交付功能。

### 安装与快速上手

从 [Releases](https://github.com/You-cn-Hub/pane/releases) 下载 `Pane-Setup-x.x.x.exe` 双击安装（可选安装目录，默认 `%LOCALAPPDATA%\Programs\Pane`，自动创建桌面与开始菜单快捷方式，装完自动启动）；或下载绿色版 `Pane-x.x.x-win-x64-portable.zip` 解压后双击 `Pane.exe`，数据存在 exe 旁边的 `data/`。

启动后点右下角 **「+ 添加文件」** 选一个常用 exe，图标自动抽出来；点右侧开关启动、再点一次关闭；拖动条目调整顺序。

开发、路线图、更新记录与贡献方式见上文英文部分与 [CHANGELOG.md](CHANGELOG.md)、[CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

[MIT](LICENSE) © You-cn-Hub
