# 給 AI agent 的分工指引

每個人開工前，把下面這句貼給自己的 AI agent（Claude Code、Codex、Cursor…），把 `X` 換成自己的角色檔名：

```text
請先讀 AGENTS.md 和 docs/agent-guides/X.md，之後的工作都照這兩份文件的規則做。讀完先用三句話告訴我你理解的：我負責什麼、哪些檔案不能改、下一步要做什麼。
```

| 角色 | 檔案 |
|---|---|
| A｜原曲解構 | [A-song.md](A-song.md) |
| B｜演唱引擎 | [B-singing.md](B-singing.md) |
| C｜評分與 AI 教練 | [C-coach.md](C-coach.md) |
| D｜練習流程與整合 | [D-practice.md](D-practice.md) |
| T｜測試與規格 | [T-testing.md](T-testing.md) |

如果你用的 AI 讀不到 repo（例如網頁版聊天），就把 `AGENTS.md` 和自己的角色檔整份貼過去。

Claude Code 會透過根目錄的 `CLAUDE.md` 自動讀 `AGENTS.md`；Codex、Cursor 本來就會讀 `AGENTS.md`。
