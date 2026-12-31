# Contributing to Tracefold

Please use synthetic examples when reporting bugs. Include your browser, OS, the expected totals and the observed totals. Never attach private transcripts, credentials, unredacted screenshots or company paths.

## Working on the app

- Edit `src/core.js` for JSONL parsing, grouping and comparisons.
- Edit `src/app.js`, `src/shell.html` and `src/style.css` for the interface. Include both Chinese and English text.
- Add a regression test in `tests.cjs` for parsing changes. Keep the sample data fictional.
- Run `node build.mjs` and `node --test tests.cjs` with Node.js 24. Commit the regenerated `Tracefold.html` alongside source changes.
- Open the HTML file locally and check the demo and redacted exports. Import `examples/demo-project` through the folder picker and by dropping the folder onto the page. Both should show 4,000 current tokens, 80% subagent share and 1,000 prior tokens. Preserve offline use and avoid external dependencies.

## 中文

报告问题时请说明系统、浏览器、预期值与实际值。只提供虚构样本，不要附带真实会话、凭据、含敏感信息的截图或公司路径。修改解析逻辑时请补充测试，修改界面时请提供中英文文案。提交前重新构建单文件应用并运行测试。

在本机打开 HTML，检查示例和脱敏导出。分别通过「选择目录」和拖放导入 `examples/demo-project`，两次都应显示本期 4,000、子代理占比 80%、上期 1,000。请保持离线运行，不引入外部依赖。
