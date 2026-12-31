# Tracefold Desktop

[简体中文](#使用桌面版) · [English](#using-the-desktop-client)

## 使用桌面版

Windows x64 预览版是单文件应用。双击 `dist/Tracefold.exe`，系统需有 WebView2 运行时。预览版未签名，首次打开时 Windows 可能提示发布者未知。

1. 初次打开显示合成数据。点 **连接本机日志** 查看默认目录是否存在。勾选希望统计的来源，点 **连接并更新**。也可以选择自己的日志文件夹。
2. 应用每 15 秒检查所选目录的变化。使用对话框或编辑搜索框时会暂停定时检查。点 **刷新** 可强制重读，**停止更新** 保留当前结果，**清除数据** 回到示例。
3. **导入日志** 支持网页版的五种格式。手动导入成功后会停止自动更新。Cursor 用量 CSV 和 OpenCode 会话 JSON 请使用手动导入。
4. **导出报告** 通过系统保存对话框写入脱敏 Markdown 或 CSV。退出后不再读取文件，下次启动需要重新选择来源。没有后台服务、开机启动项或本地会话数据库。

自动更新查找 Codex 的 `sessions` 和 `archived_sessions`、Claude Code 的 `projects`、部分 Windows 桌面版 Claude 的嵌套记录以及 Gemini CLI 的 `chats`。自选目录只查找 JSONL 和 Gemini 的 `session-*.json`，不跟随目录内的符号链接。源文件仍含私人信息，请勿分享。系统 WebView 可能保留常规浏览器缓存。

### Antigravity 桌面版与 CLI

在 **连接本机日志** 中分别勾选 **Antigravity** 和 **Antigravity CLI**。客户端只读打开用户主目录下 `.gemini/antigravity/conversations/*.db` 和 `.gemini/antigravity-cli/conversations/*.db`。自选目录和网页版不解析这些数据库。

**累计用量** 列出各工具全部已读记录，点击工具名可查看截至该工具最后一条记录的 14 天。每个来源独立按响应 ID 去重。统计使用步骤中的普通输入、输出、缓存写入和缓存读取。思考已包含在输出中，上下文压缩已计入累计，生成记录只用于识别模型。没有子代理标记的调用归入主会话。历史记录缺失或本地数据库格式变化可能导致漏计。请留意读取错误。

日志统计在本机完成。仅点击 **联网查 Antigravity 额度** 时，应用才运行本机 `agy usage --json`，使用当前 CLI 登录账号查询剩余额度和重置时间，不传入日志。桌面版和 CLI 可能登录不同账号。Token 合计无法直接换算为账单或剩余额度。

## Using the desktop client

Run the unsigned Windows x64 preview from `dist/Tracefold.exe` with WebView2 installed. Start with the synthetic demo. **Connect logs** checks which default folders are present. Select sources and choose **Connect and sync** to read their usage. You may also choose a custom folder for JSONL and Gemini session JSON files.

The client checks for changes every 15 seconds while the dashboard is idle. It defers checks during dialogs and search. **Refresh** forces a full read. **Stop syncing** keeps the current view. **Clear data** restores the demo. A successful manual import stops live updates. Use manual import for Cursor CSV and OpenCode session JSON. Exports use the system save dialog.

The native reader passes usage and attribution fields to the shared JavaScript parser. The live cache is held in memory. The system WebView may keep its usual browser cache. Closing the app ends monitoring. Source selections do not persist across launches.

### Antigravity desktop and CLI

Select **Antigravity** and **Antigravity CLI** separately in **Connect logs**. The native reader opens `~/.gemini/antigravity/conversations/*.db` and `~/.gemini/antigravity-cli/conversations/*.db` read-only. Custom folders and the web app do not import these databases.

**All-time usage** covers all records loaded for each tool. Choose a tool name to see the 14 days ending on its last record. Each source deduplicates response IDs independently. Step totals include ordinary input, output (including thinking), cache writes and reads. Checkpoint tokens are included. Generation metadata supplies model labels only. Unmarked calls count as main. Missing history or database format changes may lead to undercounts. Check for read errors.

Log analysis runs locally. Only **Check Antigravity quota online** runs the installed `agy usage --json` to request limits and reset times for the signed-in CLI account. No log data is passed to the command. The desktop account may differ. Token counts alone cannot determine charges or remaining quota.

## 构建与测试 / Build and test

从仓库根目录执行。需要 Node.js 24、Go 1.26 或更高版本。首次构建会下载 Go 依赖。Windows 上生成 x64 便携版。macOS 上需安装 Xcode 命令行工具，脚本会合并 Apple 芯片和 Intel 两种架构，生成本地临时签名的应用和 ZIP。当前预览版尚未在 Mac 上验证，也没有 Apple 开发者签名或公证。

Run from the repository root with Node.js 24 and Go 1.26 or later. The first build downloads the Go dependencies. On macOS, install Xcode Command Line Tools. The macOS build combines Apple silicon and Intel binaries, signs the app locally with an ad hoc signature and packages it as a ZIP. This preview has not been tested on a Mac or signed and notarized for distribution.

```sh
node --test tests.cjs
node desktop/build.mjs
cd desktop
go test -tags production ./...
go vet -tags production ./...
```

| Build host | Output |
| --- | --- |
| Windows | `dist/Tracefold.exe` |
| macOS | `dist/Tracefold.app`, `dist/Tracefold-macOS.zip` |

For a synthetic check, use **Import logs** on the entire [examples](../examples) folder for 7,000 current tokens. Use **Connect logs** with [multi-tool](../examples/multi-tool) as a custom folder for 1,900 current tokens from Codex and Gemini CLI only. Use `node desktop/build.mjs --prepare` to refresh the embedded page before running Go tests without packaging. The standalone web app still builds with `node build.mjs` alone.
