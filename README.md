# Tracefold

[简体中文](README.zh-CN.md) · [Download Tracefold.html](https://github.com/huangshuqian/Tracefold/releases/latest/download/Tracefold.html) · [Source ZIP](https://github.com/huangshuqian/Tracefold/archive/refs/heads/main.zip)

**Compare token usage across coding tools and models.** Tracefold is a single offline HTML file. Review Codex, Claude Code, Gemini CLI, Cursor and OpenCode usage, compare periods, inspect subagents and export redacted reports.

![Tracefold showing two weeks of synthetic usage, a subagent breakdown and the most active sessions](preview.png)

## Desktop preview

After connecting Codex or Antigravity, choose **Improve skill**. Review one `SKILL.md` before sending its text and usage counts to your selected online agent. Check the proposed changes and confirm to back up and edit the file; the result page then shows the full backup path with copy and show-in-folder buttons. Reopen the skill to compare seven days of usage on either side of the edit, with a plain-language status (no post-edit record yet, small sample or early signal), separate file-size and log-observed figures, and a detailed breakdown. Review the text differences before confirming a restore. The first launch shows a skippable three-step guide. [Review the workflow and privacy details](desktop/README.md#improve-a-skill).

Open **More → AI advice** to review local suggestions, copy an anonymized prompt or ask your signed-in Codex or Antigravity CLI for recommendations. Online runs use your provider quota. An optional [read-only stdio MCP server](desktop/README.md#ai-diagnostics) shares an explicitly selected snapshot with other agents.

The desktop **Projects** panel traces local Codex and Antigravity usage by project, session and step. Inspect skill reads, review estimates and compare independent local-date windows. The overview keeps its UTC accounting.

On Windows x64, open the portable `Tracefold.exe`. Choose **Connect tools**, select local sources and click **Start tracking**. The app checks Codex, Claude Code, supported Windows Claude Desktop folders, Gemini CLI, Antigravity and Antigravity CLI for changes every 15 seconds. **More → All-time usage & quota** covers all loaded records. Checking Antigravity quota online through the installed CLI is optional. Import Cursor and OpenCode exports manually. See the [desktop guide](desktop/README.md) for Windows and universal macOS builds.

## Try it in a minute

1. Download the latest **Tracefold.html** using the link at the top, or extract the [source ZIP](https://github.com/huangshuqian/Tracefold/archive/refs/heads/main.zip) and open its **Tracefold.html** in desktop Chrome or Edge. No server, account, API key or installation is required.
2. Explore the synthetic demo. **Model usage** shows all tools and models for the selected periods and metric. Click a model to inspect its sessions. Use the language switch for English or Simplified Chinese.
3. Select **Import logs** for tool-specific instructions or drop multiple folders and files together. Tool and model filters reflect the imported data. Choose **All tools** and a model to combine matching model names across tools.
4. Imports replace results by default. Check **Keep current results and add other tools** to add a different tool. Select all files from the same tool together. Close the import dialog to cancel.
5. Click the call count to review duplicates and coverage. Sort by **Subagent growth** and select a session to see the per-agent breakdown.

Drop the entire [examples](examples) folder to try all five tools. The raw sum of 8,900 becomes **7,000 tokens** after merging duplicates. Subagents account for 3,400 tokens. The prior period contains 1,000 tokens. The original [demo-project](examples/demo-project) alone gives 4,000 current tokens with an 80% subagent share.

## Where to find logs

| Tool | Local files |
| --- | --- |
| Codex | Rollout JSONL under `~/.codex/sessions` or the `sessions` and `archived_sessions` folders under `CODEX_HOME` |
| Claude Code | `~/.claude/projects` or the `projects` folder under `CLAUDE_CONFIG_DIR`. Keep the `subagents` folder. Some Windows desktop versions use `%LOCALAPPDATA%\Claude-3p\local-agent-mode-sessions` |
| [Gemini CLI](https://geminicli.com/docs/cli/session-management/) | Session JSON or JSONL with usage under `~/.gemini/tmp/<project>/chats` |
| [Cursor](https://cursor.com/dashboard?tab=usage) | Export a Usage CSV with English headers for date, model, input, output and cache details. Cost alone is insufficient |
| [OpenCode](https://opencode.ai/docs/cli/commands) | Replace ID with the session ID in `opencode session export ID > session.json` or the older `opencode export ID > session.json`. Import the JSON export. Database files are unsupported |

On Windows, replace `~` with `%USERPROFILE%`, for example `%USERPROFILE%\.codex\sessions`. Select only log folders or exports. If your browser restricts folder drops, use **Choose folder**. If the picker misses hidden directories, select individual files. Standalone files may lose parent associations. Review any file errors in **Data checks**.

## How to read the results

- Compare 1, 7, 14 or 30 UTC days against the immediately preceding period of the same length. The latest log date is selected initially. Missing days display as zero. Only active sessions in the selected period appear in the table. Growth uses zero for sessions missing from the prior period.
- Each tool has its own deduplication scope. The Claude Code parser skips `audit.jsonl` and reads assistant messages with a timestamp and usage fields. It merges records across files by `message.id`, falling back to `requestId`. Rows without either ID count separately. On conflicting totals it keeps the larger snapshot, preferring a main record on ties. Raw duplicates are assigned to the retained record’s date and model.
- [Codex](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/protocol.rs) counts distinct response IDs per thread. Snapshots with identical usage components in the same thread match a response when counters agree or timestamps are within five minutes. Time matching is a heuristic. With only cumulative snapshots, the parser takes differences starting from zero. A partial log may include earlier usage in its first counter. Cached reads are split from input. Output already includes reasoning.
- Gemini CLI splits cached input from prompt tokens and adds tool input and thought output. OpenCode uses message-level counts including separate reasoning tokens in output. Both merge by session and message ID.
- Cursor groups rows by UTC day and model. Without request or event IDs, each row counts separately. Avoid overlapping CSV exports. Call granularity varies by tool. Usage without a subagent marker counts as main. A missing model is shown as `unknown`.
- The total adds uncached input, output, cache creation and cache reads. Each can have a different price. Missing files, cloud sessions, other devices and changes to the log format may affect results. **Local token counts cannot establish subscription quota, overcharges or actual cost.**

## Privacy

Tracefold processes selected files in the browser. The HTML file makes no network requests and has no analytics or persistent log database. A folder picker may say “Upload”. Refresh the page or clear the import to return to the demo.

The screen can show project names and IDs. Markdown and CSV exports omit paths, prompts, project and model names, and original IDs. They retain dates, counts and usage patterns. Review them before sharing. Export covers both periods with the selected tool and model, independent of the search box and pagination.

## Development

Use Node.js 24. There are no npm dependencies.

```sh
node build.mjs
node --test tests.cjs
```

The build combines [src](src) and the license into `Tracefold.html`. See [contributing](CONTRIBUTING.md) for the file layout and privacy guidelines.

[MIT License](LICENSE). Independent project, unaffiliated with the tool providers.
