# cvder

A CV builder where the CV is **data, not a document**. You edit it by hand in the editor or let Claude do it (in-app chat or MCP), and all three use the same tools.

- **Blocks**: profile + sections (experience, education, skills, text) made of items (position, company, place, from–to, achievements).
- **Themes**: `classic`, `modern`, `compact`, `sidebar`, `timeline`, `editorial`, `terminal`. Same data, CSS only.
- **Fonts**: a font pair on top of any theme (Inter, IBM Plex, Space Grotesk, Syne, Fraunces, Playfair, DM, JetBrains Mono; Google Fonts).
- **Screenshots**: `npm run shots [theme…] -- --font=syne` renders every theme to PNG with headless Chrome (for reviewing the layout, also by Claude).
- **Job versions**: the master CV holds everything; a version for a job ad hides blocks and overrides wording without touching the master.
- **History**: every change is saved; "Istorija" → "Vrati" (restoring can be undone too).
- **PDF**: the PDF button → "Save as PDF" (A4, print CSS).
- **AI chat**: pick a block (click in the preview or ✦) and it becomes the topic of the conversation.

## Start

```bash
npm install
npm start   # http://localhost:4747
```

**In-app chat = a proxy to your Claude Code session in the terminal.** The browser only forwards messages; the session in the terminal does the work (with the full project overview) and answers through the `chat_reply` MCP tool.

- "Start terminal" in the chat (macOS) opens a **cvder** tab in iTerm (new tab if iTerm is open, otherwise a new window); without iTerm it uses Terminal. It runs `cd cvder && claude -n cvder "/cv-listen"`.
- Or by hand, in any Claude Code session in this folder: `/cv-listen`.
- The session listens through `scripts/listen.js` (long-poll to the server); a message sent while nothing is listening waits in the queue.
- The first time, Claude Code asks you to approve the `cvder` MCP server and the listener command.

## MCP (Claude Code / Claude Desktop)

`.mcp.json` in this folder registers the `cvder` server for Claude Code. For another client:

```json
{ "mcpServers": { "cvder": { "command": "node", "args": ["/full/path/to/cvder/src/mcp.js"] } } }
```

The editor shows changes made over MCP within ~2 s.

## Data

`data/cv.json` (created from `data/sample.json` on first start) and `data/history/` are in `.gitignore`: your CV stays local.

## Code

- `src/store.js` – load/save, history, resolving a job version
- `src/tools.js` – all tools (shared by the UI, MCP and chat)
- `src/render.js`, `themes/` – HTML/CSS for the preview and PDF
- `src/chatbus.js`, `scripts/listen.js`, `.claude/commands/cv-listen.md` – chat proxy to the terminal
- `src/terminal.js` – opens Terminal with the session
- `src/mcp.js`, `src/server.js`, `public/` – MCP server, local server, editor
