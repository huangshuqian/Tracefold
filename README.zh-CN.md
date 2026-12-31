# Tracefold

[English](README.md) · [下载单文件应用](https://github.com/huangshuqian/Tracefold/releases/latest/download/Tracefold.html) · [下载源码和样例](https://github.com/huangshuqian/Tracefold/archive/refs/heads/main.zip)

**查清 Claude Code 的 Token 用在了哪里。** 选择本地项目目录，比较两期主会话和子代理的用量，核对重复计数，导出不含对话内容的复盘报告。

![使用合成日志展示的用量趋势、子代理占比和会话明细](preview.png)

## 第一次使用

1. 下载上方的 **Tracefold.html**，用桌面版 Edge 或 Chrome 双击打开。无需安装、登录或填写 API Key。
2. 初次打开是合成数据，只有三个示例模型。导入后，模型列表根据日志生成。右上角可切换中英文。
3. 点击 **导入日志 → 选择目录**，选择含主文件和子代理目录的项目文件夹。想先试用，可以解压源码包，选择 [examples/demo-project](examples/demo-project)。使用源码包中的 HTML 时，也可以把整个文件夹拖到页面上。
4. 点开调用次数检查重复记录与覆盖天数。按「子代理增量」排序，再点会话查看每个代理的输入、输出、缓存写入和缓存读取。

样例本期逐行相加是 4,800，合并一条重复记录后是 **4,000**，其中子代理占 3,200。上期是 1,000。

## 在哪里找日志

| 使用环境 | 可尝试的目录 |
| --- | --- |
| Windows 命令行 | `%USERPROFILE%\.claude\projects` |
| macOS 或 Linux 命令行 | `~/.claude/projects` |
| 自定义配置目录 | `CLAUDE_CONFIG_DIR` 下的 `projects` |
| 部分 Windows 桌面版 | `%LOCALAPPDATA%\Claude-3p\local-agent-mode-sessions` |

Windows 用户可将路径粘贴至文件夹选择窗口的地址栏。桌面版的目录和格式可能随版本变化。应用会查找所选目录下兼容的 JSONL 文件，跳过 `audit.jsonl`。

若浏览器限制拖放，请改用 **选择目录**。若浏览器遗漏隐藏目录，可单独选择文件，但可能无法关联父会话。大型目录建议按项目分批查看。关闭导入窗口可取消操作，成功导入后才会替换当前结果。部分文件读取失败时，请在「数据核对」中检查失败数量。

## 统计口径

- 截止日期默认为最新记录当天。按 UTC 比较 1、7、14 或 30 天与相邻上期，缺失日期在图上按零处理。本期列表只包括本期活跃的会话。上期没有同一会话时，增量以零为基线。
- 读取带时间戳和用量的 assistant 记录。按 `message.id` 跨文件合并，缺失时回退到 `requestId`，两者都没有则逐行保留。冲突时取合计较大的记录，同量优先主会话。重复行按保留记录的日期和模型归类。
- 总量为普通输入、输出、缓存写入和缓存读取之和。各类 Token 价格不同，其他设备、云端和已删除的日志也可能缺失。**本地记录无法证明订阅额度变化或实际扣费。**

## 隐私与分享

单文件应用在本机运行，没有网络请求、埋点或持久化日志库。浏览器选择目录时可能显示「上传」。刷新页面或清除数据可恢复示例。

页面会显示项目名和 ID，截屏前请检查。Markdown 和 CSV 报告排除对话、路径、项目名、模型名和原始 ID，保留日期、用量和调用次数。导出包含当前时间及模型筛选下的两期数据，不受搜索和分页影响。分享前请复核内容，切勿在公开 Issue 中附上真实日志。

## 参与开发

使用 Node.js 24，无需安装 npm 依赖。

```sh
node build.mjs
node --test tests.cjs
```

[贡献说明](CONTRIBUTING.md) · [MIT 许可证](LICENSE)。本项目由社区独立开发，与 Anthropic 无隶属关系。
