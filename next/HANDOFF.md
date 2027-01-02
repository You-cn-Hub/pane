# Windows 隔离交接

仅在一次性 Windows Sandbox 或 VM 快照中验收。关闭共享剪贴板与网络，不映射日常用户目录。使用已准备好 Node 24、Python 3.12 x64 和 py.exe 的短路径环境。保留源码根的 .github/workflows 目录，在 next 下运行以下命令。先核对可信来源的提交及文件哈希。

## 离线分组

```powershell
node handoff.cjs
```

依次运行内置工具与 UTF-8 边界、额度及 API 账本合成用例、双包与工作流测试。子进程仅继承必要系统路径，使用临时 profile。逐组检查隔离临时根，退出移除自有工作区。任何失败均需检查退出码，SKIP 项不计为通过。模拟 MSI 仅含测试文件头。

## 已构建双包

在同版源码下，将参数换成只含 ZIP、MSI、build.json、SHA256SUMS.txt 的绝对路径和从可信 Git 记录独立核对的完整提交号。

```powershell
node handoff.cjs --pair "C:\lab\pair" "<40位提交号>"
```

额外只读检查容器头、大小、清单、版本和 SHA256。不会安装、启动或发布。清单一致不能证明发布者身份。

## 仍需实机确认

仅在上述一次性环境中，使用同版全新解包的便携副本，禁止带入 PaneData。打开设置终端搜索「逐行去重」，选择工具，输入两行相同文字。授权一次并运行，确认输出一行且授权复位，记录包版本和结果。网页 Worker 通过不能替代此项。

仅在用户明确允许该隔离环境的系统剪贴板测试后，用合成文本手动粘贴。未授权则跳过。以下 PowerShell 只生成字符串，不读写剪贴板。

```powershell
$exact = ('x' * 65532) + [char]::ConvertFromUtf32(0x1F600)
$over = 'x' + $exact
[Text.Encoding]::UTF8.GetByteCount($exact)
[Text.Encoding]::UTF8.GetByteCount($over)
```

分别应为 65536 和 65537 字节，粘贴时不要带换行。前者应完整保留末尾表情且可授权，清空后粘贴后者应禁止授权。结束后丢弃 VM 快照。
