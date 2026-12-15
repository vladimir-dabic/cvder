# cvder

A CV builder where the CV is **data, not a document**. You edit it by hand in the editor or let Claude do it (in-app chat or MCP), and all three use the same tools.

- **Blocks**: profile + sections (experience, education, skills, text) made of items (position, company, place, from–to, achievements).
- **Themes**: `classic`, `modern`, `compact`, `sidebar`, `timeline`, `editorial`, `terminal`, `panels`, `bands`, `ledger`, `swiss`, `gazette`, `datasheet`, `score`, `vertical`. Same data, CSS only.
- **Pages**: the preview lays the CV out in real A4 pages with Paged.js (page count above the preview); Export PDF waits for the same layout, so the PDF has exactly the pages you see. Items never split across pages; each theme sets its page margins with `@page`.
- **Documents**: the Master CV (everything) and job versions, listed at the top of the editor. Click one to work on it; the top bar shows which document you are editing and the PDF file it exports to. Each document has its own **PDF file name** (Export PDF writes and updates that file), **Duplicate**, job ad and rename. Versions inherit from the Master: fix something there once and every version gets it, unless the version changed that part (yellow). **History** shows the current document's changes plus inherited Master changes (or all documents with a checkbox); Restore always restores the whole file (all documents) to that moment.
- **Compare (visual diff)**: "Compare with…" above the preview shows changes on the real pages — word-level <ins>added</ins>/<del>removed</del> text, removed blocks as ghosts, colored bars for added/changed/moved — against the master CV, any History point, or an exported PDF. A side list jumps to each change; "PDF with marks" saves the marked-up version. Every Export PDF is logged (`exports/.cvder/`) with the CV as it was, so **Folder → Compare with now** shows what changed since you sent it. Claude: `compare_cv`, `list_exports`.
- **Style**: tweaks on top of any theme (header alignment, accent color, density, name size, section titles, dates, bullets) in the **Style** panel or via `set_style`; **Save as theme** keeps the look as your own theme (`themes.json` in the working folder).
- **Terms & job match**: a built-in list of ~250 roles and technologies with aliases (`data/terms.json`; add your own via `add_term` or the working folder's `terms.json`). Autocomplete for position/headline and skills, spelling cleanup (nextjs → Next.js), and **Job match** in a job version: which skills from the ad the CV shows and which are missing (also `match_job` for Claude).
- **Fonts**: a font pair on top of any theme (Inter, IBM Plex, Space Grotesk, Syne, Fraunces, Playfair, DM, JetBrains Mono; Google Fonts).
- **Screenshots**: `npm run shots [theme…] -- --font=syne` renders every theme to PNG with headless Chrome (for reviewing the layout, also by Claude).
- **Job versions**: the master CV holds everything; a version for a job ad hides blocks and overrides wording without touching the master.
- **Import**: PDF, DOCX, TXT or pasted text. The server extracts the text; your terminal Claude splits it into blocks (`import_cv`). Replace or append; the old CV stays in History.
- **AI guides**: your rules for Claude (writing, tailoring, reviewing, importing, plus your own), edited in the app ("AI guides"). Defaults in `guides/`, your edits in `data/guides/`. Claude reads them via `get_guide`.
- **Save / checkpoints**: work is autosaved all the time (nothing is lost, and you and Claude always edit the same data). **Save** (⌘S) creates a named checkpoint (e.g. “Sent to Acme”); the top bar shows “● N changes since ‘…’” or “✓ saved as ‘…’” (click it to compare). Checkpoints are kept until you delete them; one is made automatically before an import, and Claude saves one before big changes. **History** shows checkpoints and exported PDFs; every autosave step is behind “Show every autosave step”. Repeated changes of the same kind within 5 minutes are merged, and saves that change nothing are skipped.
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

## Data: the working folder

On first start the app asks where to keep your CVs (default `~/Documents/cvder`, or "Choose folder…" with the macOS picker; change it later under **Folder**). The choice is saved in `~/.config/cvder/config.json`, so the app and the MCP server use the same folder:

- `cv.json` – the CV and its job versions
- `history/` – a snapshot before every change (last 300)
- `guides/` – your edited AI guides
- `exports/` – PDFs from **Export PDF** (`2026-12-10 Name – Version.pdf`, rendered with headless Chrome; falls back to the print dialog)
- `chat.json` – the in-app chat

Until a folder is chosen, the repo's `data/` is used (gitignored). Switching to an empty folder copies the current data there; a folder that already has a `cv.json` is opened as it is.

## Code

- `src/store.js` – load/save, history, resolving a job version
- `src/tools.js` – all tools (shared by the UI, MCP and chat)
- `src/render.js`, `themes/` – HTML/CSS for the preview and PDF
- `src/chatbus.js`, `scripts/listen.js`, `.claude/commands/cv-listen.md` – chat proxy to the terminal
- `src/importer.js` – PDF/DOCX/text → plain text
- `src/guides.js`, `guides/` – AI guides (defaults) and your edits
- `src/workspace.js`, `src/finder.js`, `src/exporter.js` – working folder, macOS folder picker, PDF export
- `src/terminal.js` – opens Terminal with the session
- `src/mcp.js`, `src/server.js`, `public/` – MCP server, local server, editor
