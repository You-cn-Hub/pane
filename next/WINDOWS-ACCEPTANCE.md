# Pane Next P2.42 · Windows x64 隔离验收

在 Windows Sandbox 或全新测试账户操作，使用单独的源码仓库、无个人信息的样例和测试应用。不要打开、复制或导入原 PaneData，不启动日用版，不连接真实账号或付费服务。准备 Git、Node.js 22.24.0、npm、.NET Framework 4.x 的 csc.exe。安装依赖和下载 Electron 需要网络。使用 PowerShell 7.4+。

## 从累计补丁构建

在含 P2.32 提交的仓库根目录运行。把首行换成下载文件的绝对路径。只在基线应用一次，若已在完整 P2.42 提交上，把 worktree 命令末尾换为 HEAD 并跳过 git am。git am 需要本机已配置提交身份。

```powershell
$patch = 'C:\Temp\Pane-P2.33-P2.42.patch'
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("Pane-QA-"+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $tmp | Out-Null
$work = Join-Path $tmp 'src'
$out = Join-Path $tmp 'Pane-Preview'
git worktree add --detach "$work" 2ba809f9d50fee3ccc5d4f3f147eca00db6716be
git -C "$work" am "$patch"
Set-Location "$work/next"
git rev-parse HEAD
npm.cmd ci --ignore-scripts --no-audit --no-fund
node node_modules/electron/install.js
npm.cmd run build:helpers
npm.cmd run check
npm.cmd test
npm.cmd run portable -- "$out"
if (Test-Path "$out/PaneData") { throw 'Unexpected profile' }
Compress-Archive -Path "$out/*" -DestinationPath "$tmp/Pane-QA.zip"
Get-FileHash "$tmp/Pane-QA.zip" -Algorithm SHA256
Start-Process "$out/Pane-Next.exe" -WorkingDirectory $out
```

任一步失败即停。输出目录必须全新。脚本检查生产依赖与许可，运行独立临时配置的文件架冒烟测试。先压缩再交互，启动后仅在这份测试包旁生成测试 PaneData。不同首次启动场景分别解压测试 ZIP 到新空目录。

## 逐项记录通过、失败或未测

1. 新手教程分别试跳过、关闭、上一步和完成。选办公、游戏，重启不再弹窗。手动重看不重复建组，改名删除不影响应用。旧库兼容只用 quality.test.cjs 生成的临时库。
2. 游戏组拖入两个无害 EXE/LNK，再拖到办公。两组各有成员，全部视图无重复。打开选择器后切组（若可用）核对原目标。文件架接收 EXE 时仍是文件。单击可信应用仅启动一次，拖动不启动。用测试快捷方式改变目标后核对修复确认，取消不执行。
3. 添加此电脑、回收站和测试账户已安装的商店应用。检查名称、图标或占位、重复添加、分组、启动。删除入口后系统对象仍在、应用仍可启动。无商店样例时标未测。
4. 彩色背景上固定透明度比较模糊 0、中、高，再固定模糊改变透明度。Esc 取消应恢复，保存重启应保持。测底边和任务栏唤出、滚轮正反向及快速滚动。
5. 改悬浮大小，拖动并重启，检查位置和单击。试左右吸附、自动隐藏、边缘唤出及固定。拖文件悬停不收起。跨 100%/150% 屏、负坐标副屏、不同任务栏位置，再断开副屏，入口应保持可达。
6. Codex 初始未连接，额度未知。运行 node quota.test.cjs 检查模拟额度与异常，勿选择真实 CLI。A2A 面板默认不发送，远程地址应被拒绝。运行 node a2a.test.cjs 和 node relay.test.cjs，以本机模拟端点检查流式状态、双向确认、换行、限轮、取消和失败停止。
7. 记录测试提交、ZIP 哈希、系统版本、屏幕布局、缩放和各项结果。日志隐去账户、路径与对话。退出测试程序后丢弃测试沙箱。勿分发交互后目录。
