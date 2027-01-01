# Tracefold Desktop

[简体中文](#使用桌面版) · [English](#using-the-desktop-client)

## 使用桌面版

Windows x64 预览版是单文件应用。双击 `dist/Tracefold.exe`，系统需有 WebView2 运行时。预览版未签名，首次打开时 Windows 可能提示发布者未知。

启动时跟随系统显示语言。中文系统使用简体中文，英文及其他语言使用英文。可在 **更多** 中临时切换，下次启动重新跟随系统。

首次启动会显示可跳过的 3 步引导：认识 Tracefold 与隐私边界 → 勾选检测到的本机工具并开始统计（也可跳过或手动导入）→ 给出下一步入口。完成后在 **更多 → 使用指南** 里点 **再看一遍新手引导** 可以重看；只保存一个完成标记，Windows 位于 `%APPDATA%\Tracefold\onboarding.json`。尚未连接工具时，页面顶部会显示「这是示例数据，不是你的用量」和连接按钮。

1. 初次打开显示合成数据。点 **连接工具** 查看默认目录是否存在。勾选希望统计的来源，点 **开始统计**。也可以选择自己的日志文件夹。
2. 应用每 15 秒检查所选目录的变化。使用对话框或编辑搜索框时会暂停定时检查。打开 **更多**，点 **立即更新** 可强制重读，**停止更新** 保留当前结果，**清空当前统计** 回到示例。
3. **导入日志** 支持网页版的五种格式。手动导入成功后会停止自动更新。Cursor 用量 CSV 和 OpenCode 会话 JSON 请使用手动导入。
4. **导出报告** 通过系统保存对话框写入脱敏 Markdown 或 CSV。退出后不再读取文件，下次启动需要重新选择来源。没有后台服务、开机启动项或本地会话数据库。

自动更新查找 Codex 的 `sessions` 和 `archived_sessions`、Claude Code 的 `projects`、部分 Windows 桌面版 Claude 的嵌套记录以及 Gemini CLI 的 `chats`。自选目录只查找 JSONL 和 Gemini 的 `session-*.json`，不跟随目录内的符号链接。源文件仍含私人信息，请勿分享。系统 WebView 可能保留常规浏览器缓存。

### 优化 Skill

首页 **切换工具** 管理自动更新的日志。项目分析和 Skill 页面中的 **查看用量** 可以单独切换本机 Codex、Antigravity 桌面版或 CLI，保留首页连接。只有选择相应来源后才会读取其日志。给建议的 Agent 可在 **生成方案** 或 **方案来自** 旁切换，选择后不会自动发送。再次发送前可返回原方案。

修改状态跟随文件，切换工具后仍显示。不同路径的同名副本分开核对。系统会用备份记录的内容摘要核验文件，标记 **已优化**、**已恢复** 或 **文件已变**。找不到文件时，仅保留历史提示。为跨工具找回项目级 Skill，应用将已核对的本地绝对路径保存在该备份目录的 `manifest.path`。旧版项目记录需先在原来源打开一次分析或优化页来补齐路径。历史记录不额外计入用量或 MCP 摘要。

1. 连接 Codex 或 Antigravity，点 **优化 Skill**。默认显示最近修改的文件，再按近 30 天同会话重复读取次数排序。可搜索名字或路径。仅支持安装目录下的普通 UTF-8 `SKILL.md`（最大 192 KiB）。官方自带或插件管理的 Skill 原件也可以优化（列表带「官方原件」标记），但打开时会显示醒目警告，并且发送方案和确认写入两步都必须先勾选风险确认；链接目录和不满足条件的文件只参与统计。
2. 核对路径，展开 **检查将发送的原文**。点 **发送原文，生成方案** 后，Tracefold 才会将这一份完整文件和用量数字交给所选 Codex、Claude Code 或 Antigravity。可在 **生成方案** 和 **模型** 旁选择审阅方与模型，模型默认跟随各工具当前配置，也可填自定义模型 ID。该操作联网、使用所选账号额度；Antigravity 会在本机 Antigravity 中新建一个对话，原文会留在其历史记录中。原文中可能有密钥或私有路径，请先检查。原文不会进入诊断 MCP 快照。
3. 左右对照改动，检查指令、触发条件和权限。可以放弃，或点 **确认修改并备份**。Tracefold 只应用能在原文中唯一匹配的正文替换及可选的单行描述修改。文件已变化或无法备份会停止保存。备份含完整原文，未加密，保存在用户配置目录的 `Tracefold/skill-backups` 下，Windows 为 `%APPDATA%\Tracefold\skill-backups`。清空当前统计会保留备份。修改官方原件前同样会自动备份当前文件，但工具或插件更新仍可能覆盖你的修改，旧备份恢复后也可能不兼容新版本；警告中会建议先复制到自己的 skills 目录再优化副本。
4. 让 Agent 重新加载技能，执行相似任务。再次打开 **优化 Skill**，列表会显示「已优化 · 等使用数据」或「已优化 · 改后已用 N 次」。点该文件后，结果页顶部会写出上一版备份的完整路径，可 **复制路径** 或 **打开所在文件夹**；备份是未加密原文，请不要分享该文件夹。需要撤销时点 **查看并恢复上一版**，核对左右差异并确认后才恢复，单纯查看不会改文件。
   对比区先给一句话结论和状态标签：**还没有改后记录**、**改前没有可比记录**、**样本很少**（前后任一侧少于 3 次读取）或 **可初步参考**（前后各至少 3 次读取）。范围由「查看用量」决定，仅合计同路径记录；以最近一次修改时刻为界，比较前后各 7 天的本机记录，改后不足 7 天时只统计到当前。**文件大小估算**（`SKILL.md` 正文体积）与 **日志实测**（每步未缓存输入和输出）分开显示。展开 **怎么看出来的（明细与口径）** 可看原有五项数字、白话规则和逐次读取记录。步均用量只含加载后至压缩、结束或窗口边界的步骤，多个区间可能重叠；任务差异、模型、缓存和日志缺口都会影响解读，这里不是账单或额度，也不代表改动的因果效果。

### AI 诊断中心

连接 Codex 或 Antigravity 后，点 **更多 → AI 用量建议**。选定本地日期、来源和项目，日期选完即刷新。左侧显示本机规则建议，点编号可以查看 Skill 读取、项目或具体步骤。读取尝试不一定成功，输入变化也可能来自其他工具和缓存。

右侧是一张默认折叠的可选卡片 **「可选：让 AI 再复核一遍（会消耗账号额度）」**，不是必做步骤。展开后说明它与左侧本地规则的区别：左边只检查固定的几类问题（重复读取、闲置 Skill、正文过长、加载后输入变多）；右边让 AI 结合同一份匿名统计，给出 2–3 条带编号、具体数字和复测指标的建议，**只生成文字建议，不改任何文件**。

- **生成 AI 建议** 支持已安装并登录的 **Codex CLI、Claude Code、Antigravity** 三种；其他 AI 请用 **复制给其他 AI**。子进程没有代理环境变量时会自动沿用 Windows 系统代理，避免 Codex / Claude Code 因连不上服务而超时。Agent 下方可选择 **模型**，默认是 **跟随默认**（使用各工具当前配置的模型）；Codex 的列表来自本机 `codex debug models`，Claude Code 提供 Opus 5.6 / Opus 5.5 / Sonnet 5.6 / Sonnet 5.5 / Fable 5.2 / Haiku 5.5，Antigravity 的列表从正在运行的 Antigravity 本地服务读取当前模型和推理档位（客户端未运行时显示常见项），也可以选 **自定义模型 ID…** 手填。模型只影响这次请求，留空则跟随默认。Codex 与 Claude Code 使用各自 CLI 启动独立临时工作区，通过 stdio MCP 提供当期匿名快照；Antigravity 通过本机 Antigravity 的本地入口新建一个标题为 `Tracefold AI advice` 的对话，把同一份脱敏提示词和统计直接发进去，使用 **Antigravity 的额度（不是 Antigravity CLI 的额度）**，不调用 `agy`。选择 Antigravity 前需要先打开并登录 Antigravity 客户端；这次对话会出现在 Antigravity 的历史记录中。一次运行最多等待两分钟；关闭面板会停止等待，但 Antigravity 中已开始的对话可能继续。Antigravity 单条消息有长度上限，超长时会提示改用其他 AI。不会修改 Skill 或配置外部客户端。
- 模型请求会联网并消耗所选账号额度（Antigravity 选项走 Antigravity 账号额度）。Tracefold 提供日期、计数、估算体积及 S01、P01 等快照内编号。名称、会话 ID、路径、对话与正文不进入发送给 AI 的统计。Agent 可能按自身设置保存会话或加载自己的上下文。**已读取匿名快照**（Antigravity 显示为 **已通过 Antigravity 完成对话**）仅表示这次请求完成，引用和建议仍需人工核对。
- 如果建议引用了 Skill（如 `S01`），绿色结果卡片下方会出现 **去优化这个 Skill · 名称** 按钮；点击会直接打开该 Skill 的优化页，仍需按优化流程发送原文、核对差异并确认备份后才会改文件，不会自动套用 AI 建议。官方自带或插件管理的 Skill 原件也可以打开并优化，但会先显示醒目警告并要求两次勾选确认风险；只有链接目录或不满足编辑条件的 Skill 会显示只读说明。
- 展开 **先看要发送的匿名数据** 可以预览将发送的脱敏提示词和统计；包含至多 8 项 Skill 与 4 个项目。**复制给其他 AI** 不会调用本机 Agent。每个 Agent 的最近一份报告留在当前连接的内存里，切换来源或停止同步会清空。已更换数据时，旧报告单独标明。
- **高级：让其他 MCP 客户端读取（1 小时）** 可注册独立的本地服务。程序为当前 Tracefold 可执行文件，参数是单个 `mcp`。点 **共享一小时** 后，按页面显示的命令自行注册（含 Codex、Claude Code、Antigravity CLI 示例），或把配置项合并到客户端。不要覆盖已有配置。内置 AI 复核无需这一步。

服务按请求读取用户配置目录里的 `Tracefold/diagnostics/shared.json`，没有网络监听。此快照涵盖当前筛选下的全部匿名行，独立于之后的刷新和客户端退出。更改范围后需要重新共享。到期后服务拒绝读取，**撤销共享** 会删除快照文件，不能收回其他客户端已复制的数据。内置诊断使用独立的短时快照，正常结束后清理。

| MCP 工具 | 用途 |
| --- | --- |
| `tracefold_diagnose` | 获取已共享范围、汇总、覆盖情况和优先检查项 |
| `tracefold_skills` | 获取匿名 Skill 统计，可选 `page` 从 1 开始，每页 20 行 |
| `tracefold_projects` | 获取匿名项目统计，分页方式相同 |

### 项目与 Skill 分析

连接 Codex、所选归档或 Antigravity 桌面版和 CLI 后，点 **查看项目**。它单独读取一次本机快照。关闭后重开可更新。日期按本地时区逐步筛选，含首尾两天；选完日期即刷新。默认从最新一步回看 30 天，也可选全部历史。原总览、累计和报告继续使用原有口径。

- **按项目** 按未缓存输入加输出排序。推理是输出的子项。单击项目查看会话，再点会话进入单步曲线。**合并或忽略** 可把完整路径设为相同别名，或排除目录及其子目录。停止同步后规则清空。
- **看会话** 按各自的日志线程编号，保留窗口外的步号偏移。Codex 从 `session_meta.cwd` 取目录，只统计 `token_usage_record`，按线程与响应 ID 去重。调用前记录的工具请求归到该次模型响应。Antigravity 从 `conversation_summaries.db` 关联工作区，单一工作区优先，否则使用项目 ID 或标记未识别。只统计各自 `brain/*/.system_generated/logs/transcript.jsonl` 的 `PLANNER_RESPONSE`。压缩只标记边界。缺少轨迹的数据库不会补入。原总览用 UTC 和数据库步骤，包含压缩且会去除复制响应，因此两个视图的总数可能不同。
- **按 Skill** 识别常见读文件命令和工具中的 `skills/<目录>/SKILL.md`。按路径区分副本，记录读取尝试。工具封装、动态路径、失败的命令或脚本示例可能造成漏计或误判。目录体积使用当前安装的清单，不还原历史版本。仅扫描用户与工作区的 Skill 安装目录、Codex 插件缓存和 Antigravity 配置及内置目录。安装路径和项目路径会显示在本机界面，请勿分享真实截图。
- 点击 Skill 核对每一次的步号、下一步未缓存输入减本步的差值、后续至压缩或结束的步均用量。窗口边界截断统计。同一步多个加载共享一次变化，后续区间可能重叠。描述至少 180 字符且无读取、同会话重复读取、至少 3 次可比较且平均增加至少 1,000、或正文估计至少 1,500 Token 且至少两次并过半或恰好一半在 3 步内结束，会触发相应提示。这些阈值用于人工复查。
- **对比用量** 把「改前」和「改后」两组日期放在同一张「对比范围」卡片里，只留一个「更新对比」按钮；两段相互独立，可重叠。汇总和表格都按「改前 → 改后」显示数字，日期填错时提示直接出现在卡片下方。工作量、缓存和模型的变化也会影响结果。读取后的差值无法证明因果或实际账单金额。

### Antigravity 桌面版与 CLI

在 **连接工具** 中分别勾选 **Antigravity** 和 **Antigravity CLI**。客户端只读打开用户主目录下 `.gemini/antigravity/conversations/*.db` 和 `.gemini/antigravity-cli/conversations/*.db`。自选目录和网页版不解析这些数据库。

**更多 → 累计用量和额度** 列出各工具全部已读记录，点击工具名可查看截至该工具最后一条记录的 14 天。每个来源独立按响应 ID 去重。统计使用步骤中的普通输入、输出、缓存写入和缓存读取。思考已包含在输出中，上下文压缩已计入累计，生成记录只用于识别模型。没有子代理标记的调用归入主会话。历史记录缺失或本地数据库格式变化可能导致漏计。请留意读取错误。

日志统计在本机完成。仅点击 **联网查 Antigravity 额度** 时，应用才运行本机 `agy usage --json`，使用当前 CLI 登录账号查询剩余额度和重置时间，不传入日志。桌面版和 CLI 可能登录不同账号。Token 合计无法直接换算为账单或剩余额度。

## Using the desktop client

Run the unsigned Windows x64 preview from `dist/Tracefold.exe` with WebView2 installed. Start with the synthetic demo. **Connect tools** checks which default folders are present. Select sources and choose **Start tracking** to read their usage. You may also choose a custom folder for JSONL and Gemini session JSON files.

On first launch a skippable three-step guide introduces what Tracefold does and its privacy limits, offers the detected local tools to start tracking, and then points to the next steps. Reopen it from **More → User guide → Show the welcome guide again**. Only a completion flag is stored, at `%APPDATA%\Tracefold\onboarding.json` on Windows. Until a tool is connected, a banner at the top of the page says the numbers are demo data and offers a connect button.

The client checks for changes every 15 seconds while the dashboard is idle. It defers checks during dialogs and search. Under **More**, **Refresh now** forces a full read. **Stop syncing** keeps the current view. **Clear view** restores the demo. A successful manual import stops live updates. Use manual import for Cursor CSV and OpenCode session JSON. Exports use the system save dialog.

The native reader passes usage and attribution fields to the shared JavaScript parser. The live cache is held in memory. The system WebView may keep its usual browser cache. Closing the app ends monitoring. Source selections do not persist across launches.

### Improve a skill

The desktop client checks the OS display language at startup. Chinese selects Simplified Chinese. All other languages default to English. Switch temporarily in **More**.

Use **Switch tools** on the dashboard to change live connections. Within analysis or skill review, **Usage from** switches the log source independently of the dashboard. **Reviewer** and **Proposed by** switch the CLI without sending the file. You can return to the previous proposal before sending again.

The status follows each verified file across sources. Separate copies with the same name retain independent histories. Tracefold compares the file to its last saved version and marks it optimized, restored or changed. Missing files show historical entries only. For project skills the backup folder stores the verified local absolute path in `manifest.path`. Open analysis or skill review once with the original source to migrate older project records. History adds no usage or MCP rows.

1. Connect Codex or Antigravity, then select **Improve skill**. Search by name or path. Recent edits come first, followed by repeat reads over 30 days. Directly installed UTF-8 manifests up to 192 KiB are eligible. Official built-in and plugin-managed originals can also be edited (marked **official file** in the list), but they show a prominent warning and require an explicit risk confirmation both before sending a proposal and before applying it; linked folders and ineligible files stay read-only.
2. Check for secrets before clicking **Send text for review**. This sends the selected file and usage numbers to your signed-in Codex, Claude Code or Antigravity. Pick the reviewer and a **Model** first; Model defaults to each tool's current model and also accepts a custom model ID. Online calls use the selected account's quota. Antigravity starts a new conversation in your local Antigravity app, so the file text stays in its history. The file stays out of the diagnostic MCP snapshot.
3. Check the proposed edits, including triggers and permissions. Discard or choose **Back up and apply**. Tracefold accepts unique literal body edits and an optional one-line description. A changed source or backup failure stops the edit. Backups contain the full unencrypted original under `Tracefold/skill-backups` in the user configuration directory. Clearing usage leaves them in place. Writing an official original also backs up the current file first, but tool or plugin updates may still overwrite the change and an older restored backup may not match a later version; the warning recommends copying the skill into your own skills folder first.
4. Reload the skill and try similar tasks. Reopen **Improve skill**: the list marks each edited file as **Optimized · no new loads yet** or **Optimized · N loads since**. Opening the skill first shows the full path of the latest backup with **Copy path** and **Show in folder** buttons; the backup is unencrypted, so do not share the folder. Select **Review previous version** to see the side-by-side differences; nothing is restored until you confirm.
   The comparison card leads with a one-line summary and a text status: **No post-edit record yet**, **Nothing to compare before**, **Small sample** (either side has fewer than 3 loads) or **Early signal** (at least 3 loads on each side). Windows cover 7 days before and after the latest write for the selected usage source; partial windows end at the current time. **File size estimate** (`SKILL.md` text volume) is shown separately from **Observed in logs** (uncached input and output per step). Expand **How this is calculated** for the five numbers, plain-language rules and every counted load. Means include steps after a read until compaction, log end or window end, and intervals can overlap. Task mix, models, caching and missing logs all affect the result; this is not a bill or quota and does not prove the edit caused the difference.

### AI diagnostics

Select **More → AI advice** after connecting Codex or Antigravity. Choose date, agent and project filters; dates refresh immediately. Rule-based suggestions run locally on the left. Select an ID to inspect its evidence.

On the right is a collapsed optional card, **Optional: ask an AI for a second review (uses quota)**. It is not required. Expanding explains the difference from the local rules: the left side checks fixed patterns (repeated reads, idle skills, oversized bodies, input increases after loads); the right side asks an AI to review the same anonymous metrics and return 2–3 suggestions with IDs, actual numbers and a validation metric. It only writes text advice and never edits files.

- **Generate AI advice** supports a signed-in **Codex CLI, Claude Code or Antigravity**; for any other AI use **Copy for another AI**. When no proxy variables are set, child processes inherit the Windows system proxy so Codex / Claude Code do not time out on proxied networks. Below the agent picker, **Model** defaults to **Use default** (each tool's current model); Codex entries come from the local `codex debug models` catalog, Claude Code offers Opus 5.6 / Opus 5.5 / Sonnet 5.6 / Sonnet 5.5 / Fable 5.2 / Haiku 5.5, and Antigravity reads its current models and reasoning levels from the running local Antigravity service (showing common entries when the app is closed); **Custom model ID…** accepts any ID. The model applies to this request only. Codex and Claude Code run in a temporary workspace with a private read-only stdio MCP snapshot. Antigravity starts a conversation titled `Tracefold AI advice` in your local Antigravity app and sends the same redacted prompt and metrics directly; it uses **Antigravity quota, not Antigravity CLI quota**, and never calls `agy`. Antigravity must be open and signed in first, and the conversation appears in its history. There is a two-minute wait limit; closing the dialog stops waiting, but an Antigravity conversation already started may continue. One Antigravity message has a length limit; if the snapshot is too long, choose another AI. No skill or external client configuration is modified.
- Model requests go online and use the selected account's quota (the Antigravity option uses Antigravity quota). The payload contains dates, counts, size estimates and snapshot-specific IDs. It excludes names, conversation IDs, paths and source text. Your agent may load its own context and retain conversations. **Read anonymous snapshot** (shown as **Answered in Antigravity** for Antigravity) only confirms the request completed. Verify citations and suggestions yourself. The latest report per agent stays in memory until disconnect or source change.
- When a suggestion cites a Skill (such as `S01`), the green result card shows **Improve this skill · name** buttons. They jump directly to that skill's optimization page; you still review the source text, inspect the diff and confirm the backup before any file changes. AI advice is never applied automatically. Official built-in and plugin-managed original files can be opened and edited too, but show a prominent warning and require two explicit risk confirmations; only linked folders or ineligible files show a read-only explanation.
- **Preview anonymous data to be sent** shows the redacted prompt and up to eight skills and four projects. **Copy for another AI** does not run a local agent.
- Under **Advanced: share with another MCP client (1 hour)**, launch the Tracefold executable with one argument, `mcp`, over stdio. Register it using the displayed command (examples for Codex, Claude Code and Antigravity CLI) or merge the JSON with your existing configuration. Click **Share for 1 h** to publish the filtered anonymous snapshot. Not needed for the built-in AI review. The tools are `tracefold_diagnose`, `tracefold_skills` and `tracefold_projects`. The last two accept an optional one-based `page` of 20 records. No network listener is required. The snapshot in the user configuration folder under `Tracefold/diagnostics/shared.json` is independent of subsequent refreshes and remains accessible after closing the app until expiry or revocation. Revoke to delete the file. Revocation cannot recall copies. Built-in CLI runs use separate temporary files with no global registration.

### Projects & skills

Connect Codex (including selected archives), Antigravity or Antigravity CLI, then open **Projects**. Reopen to refresh this snapshot. Dates include both endpoints in local time and apply per response; changing a date refreshes immediately. The default covers 30 days through the latest step. The existing UTC overview and exports stay independent.

Projects rank by uncached input plus output. Reasoning is part of output. Use **Folder rules** to merge paths by alias or exclude subtrees until you disconnect. Select a project, then a session, to inspect the curve. Codex uses session cwd and detailed usage records deduplicated by thread and response. Antigravity joins workspace summaries to transcript planner responses. Checkpoints mark boundaries. Databases without transcripts are omitted. The overview counts checkpoint generation and deduplicates copied responses separately.

**Skill review** infers read attempts from common tool and shell calls, including relative paths. Wrappers, failed commands and code examples can cause misses or false positives. Manifest sizes come from current local installation folders, including workspace skills, plugins and built-ins. Paths are visible locally. The next step's uncached input minus the current step's input is an estimate. Concurrent reads share that delta. Means are clipped at compaction, log end or the window boundary. Intervals can overlap. Review individual events before acting on suggestions. **Before / after** places both date ranges in one **Comparison range** card with a single **Update comparison** action; the two windows are independent and may overlap. Totals and tables read before → after, and validation messages appear below the same card. Changes in task mix, caching and models affect the results.

### Antigravity desktop and CLI

Select **Antigravity** and **Antigravity CLI** separately in **Connect tools**. The native reader opens `~/.gemini/antigravity/conversations/*.db` and `~/.gemini/antigravity-cli/conversations/*.db` read-only. Custom folders and the web app do not import these databases.

**More → All-time usage & quota** covers all records loaded for each tool. Choose a tool name to see the 14 days ending on its last record. Each source deduplicates response IDs independently. Step totals include ordinary input, output (including thinking), cache writes and reads. Checkpoint tokens are included. Generation metadata supplies model labels only. Unmarked calls count as main. Missing history or database format changes may lead to undercounts. Check for read errors.

Log analysis runs locally. Only **Check Antigravity quota online** runs the installed `agy usage --json` to request limits and reset times for the signed-in CLI account. No log data is passed to the command. The desktop account may differ. Token counts alone cannot determine charges or remaining quota.

## 构建与测试 / Build and test

从仓库根目录执行。需要 Node.js 24、Go 1.26 或更高版本。首次构建会下载 Go 依赖。Windows 上生成 x64 便携版。macOS 上需安装 Xcode 命令行工具，脚本会合并 Apple 芯片和 Intel 两种架构，生成本地临时签名的应用和 ZIP。当前预览版尚未在 Mac 上验证，也没有 Apple 开发者签名或公证。

Run from the repository root with Node.js 24 and Go 1.26 or later. The first build downloads the Go dependencies. On macOS, install Xcode Command Line Tools. The macOS build combines Apple silicon and Intel binaries, signs the app locally with an ad hoc signature and packages it as a ZIP. This preview has not been tested on a Mac or signed and notarized for distribution.

```sh
node --test tests.cjs desktop/insights.test.cjs desktop/diagnosis.test.cjs
node desktop/build.mjs
cd desktop
go test -tags production ./...
go vet -tags production ./...
```

| Build host | Output |
| --- | --- |
| Windows | `dist/Tracefold.exe` |
| macOS | `dist/Tracefold.app`, `dist/Tracefold-macOS.zip` |

For a synthetic check, use **Import logs** on the entire [examples](../examples) folder for 7,000 current tokens. Use **Connect tools** with [multi-tool](../examples/multi-tool) as a custom folder for 1,900 current tokens from Codex and Gemini CLI only. Use `node desktop/build.mjs --prepare` to refresh the embedded page before running Go tests without packaging. The standalone web app still builds with `node build.mjs` alone.
