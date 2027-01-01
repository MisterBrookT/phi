# Agent work: delegation, long tasks, sessions together

How a session keeps working without brook babysitting it.

| Plugin | Tool / command | Method |
|---|---|---|
| subagents | `subagent` (start, status, steer, stop, close) | Wraps pi-subagents. Two roles, `worker` and `scout` (Codex style): a child keeps the parent's prompt and tools; its model is the task's, else the role's in `~/.phi/models.yaml`, else the parent's; the role adds a few lines (`agents/*.md`). Fresh context unless `fork`; `worktree:true` isolates. Completion notifies the parent. Also loads LSP |
| job | `job` | Up to 4 shell jobs; completion wakes the agent; on the shared check clock. Kept across an in-place reload, stopped on exit |
| todo | `update_plan`, `/todo` | Whole plan per call; drawn by every screen from screen-state |
| chat | `chat`, `talk_queue`, `/talk` | Pure messaging, no wait timers: one conversation per pair of sessions; a message wakes the receiver. `/talk` queues reports while brook talks |
| session | `session` (start, assign, list, drop) | The global work unit for long-lived sessions, started here or already live: each one assigned is open on the shared check clock until it sends `done:` or stops |
| check | `check` | Sets the next check, in N minutes, for everything open (jobs, subagents, sessions) |
| question | `question` | 1-3 choices for brook, on the Mac and the phone card |
| remote (`session/side.ts`) | `/side <question>`, `/btw <question>` | A new session that knows this chat (what the model still sees), beside it: the other half of the split, on iPhone the page with a row back. The work here goes on and gets nothing written |
| resume | — | Resume a turn cut by reload/restart |

Shared mechanics in `core/`: state reminders (hidden, append-only, cache-friendly; the todo plan after compaction), holding an automatic input while `/talk` is on (the add-on with `/talk` owns the queue; `core/inject.ts` asks it with `pix:talk:hold` and sends the input itself when nobody holds it), the shared check clock (at 30 and 60 min, then the lead decides) for every open job, subagent and session, background-state events.

## Rules that matter

- Reminders append, never rewrite history, so the request prefix stays cacheable.
- No hidden scheduler: every wake is a job end, a message, or a check brook's agent asked for.
- Children never get more permissions than the parent.
- Session names say the job, not the folder: `news-infra`, `news-running`, `news-docs`, never `phi-2` or a folder plus a number (brook 10-28). Renaming keeps the session's stable id, its history, which loops it owns, its place in its line's group and its chats with other sessions.

Check: `node scripts/test-run.mjs --area job/subagents`, `--area chat`.
