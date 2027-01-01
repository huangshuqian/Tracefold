# Tracefold

[English](README.md) · [下载单文件应用](https://github.com/huangshuqian/Tracefold/releases/latest/download/Tracefold.html) · [下载源码和样例](https://github.com/huangshuqian/Tracefold/archive/refs/heads/main.zip)

**看清不同编程工具和模型用了多少 Token。** 在一个离线页面汇总 Codex、Claude Code、Gemini CLI、Cursor 和 OpenCode 的用量，比较两期变化，查看子代理明细，导出脱敏报告。

![使用合成日志展示的用量趋势、子代理占比和会话明细](preview.png)

## 桌面预览版

连接 Codex 或 Antigravity 后，点 **优化 Skill**，选择一份本地 `SKILL.md`。点 **发送原文，生成方案** 会将该文件和用量数字交给你选择的联网 Agent。逐条检查改动，确认后应用会先备份再修改；结果页会写出备份完整路径，可复制或打开所在文件夹。再次打开该 Skill 可对比修改前后各 7 天的用量，状态和口径会写清楚（没有改后记录、样本很少或可初步参考），并可查看原文差异后确认恢复。首次打开有可跳过的 3 步引导。[查看操作和隐私说明](desktop/README.md#优化-skill)。

**更多 → AI 用量建议** 集中显示本地建议。可复制脱敏提示词，也可调用本机已登录的 Codex 或 Antigravity CLI 生成建议，联网时使用自己的账号额度。通过[只读 MCP 服务](desktop/README.md#ai-诊断中心)可选择向其他 Agent 共享一小时匿名快照。

Windows x64 便携版双击 `Tracefold.exe` 即可运行。点 **连接工具**，勾选来源，再点 **开始统计**。客户端每 15 秒检查一次变化。Codex、Claude Code、部分 Windows 版 Claude、Gemini CLI、Antigravity 桌面版和 Antigravity CLI 支持自动更新。点 **更多 → 累计用量和额度** 可查看全部已连接记录。Antigravity 账号额度仅在点击查询时通过本机 CLI 联网读取。Cursor、OpenCode 可手动导入。详见[桌面版使用与构建说明](desktop/README.md)，包括 macOS 通用应用的构建方式。

在桌面端连接 Codex 或 Antigravity 后，打开 **查看项目**。按本地日期切换项目和 Agent，查看逐步消耗、Skill 读取记录、优化建议与改前改后变化。增量为日志估算。原总览仍使用 UTC。

## 第一次使用

1. 点上方 **下载单文件应用** 获取最新版 **Tracefold.html**，用桌面版 Edge 或 Chrome 打开；也可以解压[源码包](https://github.com/huangshuqian/Tracefold/archive/refs/heads/main.zip)打开其中的同名文件。无需安装、登录或填写 API Key。
2. 初次打开是合成数据。点 **模型用量** 比较各工具和模型的本期、上期用量，点模型名查看对应会话。这个窗口始终展示所选日期范围和指标下的全部工具和模型。右上角可以切换语言。
3. 点击 **导入日志**，按工具查看文件位置，或直接拖入多个目录和文件。导入后，工具和模型列表由记录生成。选择「全部工具」再选模型可汇总多个工具里同名的模型。
4. 下一次导入默认替换结果。勾选 **保留当前结果，追加其他工具** 可分次加载不同工具。同一工具的多个文件请一次选齐。关闭导入窗口可取消操作。
5. 点开调用次数核对重复记录与覆盖天数。按「子代理增量」排序，再点会话查看每个代理的输入、输出、缓存写入和缓存读取。

**试用样例**　将整个 [examples](examples) 文件夹拖入页面，本期逐行相加为 8,900，去重后 **7,000**，子代理占 3,400，上期为 1,000。仅导入 [demo-project](examples/demo-project) 时本期为 4,000，子代理占 80%。

## 在哪里找日志

| 工具 | 支持的本地文件 |
| --- | --- |
| Codex | `~/.codex/sessions` 或 `CODEX_HOME` 下的 `sessions`、`archived_sessions`，选择 rollout JSONL |
| Claude Code | `~/.claude/projects` 或 `CLAUDE_CONFIG_DIR` 下的 `projects`，保留 `subagents` 目录。部分 Windows 桌面版可尝试 `%LOCALAPPDATA%\Claude-3p\local-agent-mode-sessions` |
| [Gemini CLI](https://geminicli.com/docs/cli/session-management/) | `~/.gemini/tmp/<项目>/chats` 中带用量的会话 JSON 或 JSONL |
| [Cursor](https://cursor.com/dashboard?tab=usage) | 从 Usage 页面导出英文表头的 CSV，需日期、模型、输入、输出和缓存明细。只有金额的报表无法统计 |
| [OpenCode](https://opencode.ai/docs/cli/commands) | 用 `opencode session export ID > session.json` 导出会话，旧版可用 `opencode export ID > session.json`。用实际会话 ID 替换 ID。请导入 JSON 文件，数据库文件暂不支持 |

Windows 可将 `~` 替换为 `%USERPROFILE%`，例如 `%USERPROFILE%\.codex\sessions`。请只选择日志目录或导出文件。若浏览器限制拖放，请改用 **选择目录**。若遗漏隐藏目录，可单独选择文件，但可能无法关联父会话。部分文件读取失败时，请在「数据核对」中检查失败数量。

## 统计口径

- 截止日期默认为最新记录当天。按 UTC 比较 1、7、14 或 30 天与相邻上期，缺失日期在图上按零处理。本期列表只包括本期活跃的会话。上期没有同一会话时，增量以零为基线。
- 各工具独立去重。Claude Code 读取带时间戳和用量的 assistant 记录，跳过 `audit.jsonl`。按 `message.id` 跨文件合并，缺失时回退到 `requestId`，两者都没有则逐行保留。冲突时取合计较大的记录，同量优先主会话。重复行按保留记录的日期和模型归类。
- [Codex](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/protocol.rs) 优先按线程和响应 ID 统计。快照的单次用量分项与同线程明细完全一致，且累计值相同或相隔不超过 5 分钟时，快照并入明细。时间匹配是近似规则。只有累计快照时按相邻差值计算，首条从零算起。缓存读取从输入中拆出，推理已包含在输出中。片段日志的首条累计值可能包含更早的调用。
- Gemini CLI 将工具输入计入普通输入、思考计入输出，并从输入拆出缓存。OpenCode 读取消息级用量，将单列推理计入输出。两者按会话和消息 ID 合并。
- Cursor 按 UTC 日期和模型分组。无请求或事件 ID 时逐行统计，请勿导入重叠的 CSV。各工具记录一次调用的粒度可能不同。无子代理标识的用量计入主会话，未报告模型时显示 `unknown`。
- 总量为普通输入、输出、缓存写入和缓存读取之和。各类 Token 价格不同，其他设备、云端和已删除的日志也可能缺失。**本地记录无法证明订阅额度变化或实际扣费。**

## 隐私与分享

网页版在本机运行，没有网络请求、埋点或持久化日志库。浏览器选择目录时可能显示「上传」。刷新页面或清除数据可恢复示例。

页面会显示项目名和 ID，截屏前请检查。Markdown 和 CSV 报告排除对话、路径、项目名、模型名和原始 ID，保留日期、用量和调用次数。导出包含当前日期、工具和模型筛选下的两期数据，不受搜索和分页影响。分享前请复核内容，切勿在公开 Issue 中附上真实日志。

## 参与开发

使用 Node.js 24，无需安装 npm 依赖。

```sh
node build.mjs
node --test tests.cjs
```

[贡献说明](CONTRIBUTING.md) · [MIT 许可证](LICENSE)。本项目由社区独立开发，与上述工具厂商无隶属关系。
