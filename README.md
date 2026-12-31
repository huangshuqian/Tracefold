# Tracefold

[简体中文](README.zh-CN.md) · [Download Tracefold.html](https://github.com/huangshuqian/Tracefold/releases/latest/download/Tracefold.html) · [Source ZIP](https://github.com/huangshuqian/Tracefold/archive/refs/heads/main.zip)

**Find out where your Claude Code tokens went.** Tracefold is a single offline HTML file. Open a project folder to compare main sessions with subagents, check how much duplicate log entries add, and export a report without sharing your conversations.

![Tracefold showing two weeks of synthetic usage, a subagent breakdown and the most active sessions](preview.png)

## Try it in a minute

1. Download **Tracefold.html** above, or extract the source ZIP. Open the file locally in desktop Chrome or Edge. No server, account, API key or package installation is required.
2. Explore the synthetic demo. Use the language switch at the top for English or Simplified Chinese. The model filter only lists models found in the loaded data.
3. Select **Import logs → Choose folder**. Try [examples/demo-project](examples/demo-project) from the ZIP, or select a project folder from the locations below. Keep the main transcript and its `subagents` directory together. If you opened the HTML from the source ZIP, you can also drag the whole folder onto the page.
4. Click the call count to inspect duplicates and coverage. Try sorting by **Subagent growth**, then click a session to see per-agent input, output, cache writes and cache reads.

The two sample files produce **4,000 tokens** in the current window, including 3,200 from a subagent. Summing every row gives 4,800 because one main response was logged twice. The preceding window contains 1,000 tokens.

## Where to find logs

| Setup | Folder to try |
| --- | --- |
| Windows CLI | `%USERPROFILE%\.claude\projects` |
| macOS or Linux CLI | `~/.claude/projects` |
| Custom config | The `projects` folder under `CLAUDE_CONFIG_DIR` |
| Some Windows desktop installations | `%LOCALAPPDATA%\Claude-3p\local-agent-mode-sessions` |

Desktop layouts vary. Tracefold looks for compatible JSONL transcripts in nested directories and skips `audit.jsonl`. If your browser restricts folder drops, use **Choose folder**. If the picker misses hidden directories, choose the individual project files. Standalone files may lose parent associations.

Import large collections one project at a time. Close the import dialog to cancel. A successful import replaces the current results. If some files could not be read, review the error count in **Data checks**.

## How to read the results

- Compare 1, 7, 14 or 30 UTC days against the immediately preceding period of the same length. The latest log date is selected initially. Missing days display as zero. Only active sessions in the selected period appear in the table. Growth uses zero for sessions missing from the prior period.
- The parser reads assistant messages with a timestamp and usage fields. It merges records across files by `message.id`, falling back to `requestId`. Rows without either ID count separately. On conflicting totals it keeps the larger snapshot, preferring a main record on ties. Raw duplicates are assigned to the retained record’s date and model.
- The total adds uncached input, output, cache creation and cache reads. Each can have a different price. Missing files, cloud sessions, other devices and changes to the log format may affect results. **Local token counts cannot establish subscription quota, overcharges or actual cost.**

## Privacy

Tracefold processes selected files in the browser. The local app makes no network requests and has no analytics or persistent log database. A folder picker may say “Upload”. Refresh the page or clear the import to return to the demo.

The screen can show project names and IDs. Markdown and CSV exports omit paths, prompts, project and model names, and original IDs. They retain dates, counts and usage patterns. Review them before sharing. Export covers both filtered periods, independent of the search box and pagination.

## Development

Use Node.js 24. There are no npm dependencies.

```sh
node build.mjs
node --test tests.cjs
```

The build combines [src](src) and the license into `Tracefold.html`. See [contributing](CONTRIBUTING.md) for the file layout and privacy guidelines.

[MIT License](LICENSE). Independent project, unaffiliated with Anthropic.
