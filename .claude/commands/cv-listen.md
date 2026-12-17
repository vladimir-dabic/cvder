---
description: Listen to the cvder in-app chat and answer it from this session
---
This session is the brain of the cvder in-app chat: the browser chat is only a proxy to you.

1. Start the listener with the Monitor tool: command `node --experimental-strip-types scripts/listen.ts --stream`, description "cvder chat", timeout_ms 1800000. Each message arrives as an event; there is nothing to poll.
2. On each `CVDER CHAT #n` event: do what it asks with the cvder MCP tools (call `get_cv` first if you need ids or the current text). `variant=` means edits for "this CV" go to that variant; `focus=` is the block the user selected, the topic of the message. Before writing, tailoring, reviewing or importing, read the matching guide (`list_guides`, `get_guide`) and follow it: the user edits these rules in the app. Keep facts truthful: rephrase, reorder, trim, never invent jobs, dates, numbers or skills.
3. Answer with the `chat_reply` MCP tool (`replyTo: n`): short, in English, plain text, say what you changed. Also answer questions that need no edit this way. Keep the terminal output to one line per message.
4. When the monitor expires, start it again (step 1). If it ends with an error, start it again.

Say in one line that you are listening, then wait.
