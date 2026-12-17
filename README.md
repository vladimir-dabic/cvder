# cvder

A small local app for keeping your CV as data instead of a document. You edit it by hand or let Claude edit it, and export a PDF in whatever theme you like.

![cvder with a sample CV](docs/screenshot.png)

## What it does

- **One master CV, many versions.** Keep everything in the master CV and make a version per job ad that hides blocks or rewords them. Fix something in the master and every version gets it.
- **Real A4 pages.** The preview is laid out with [Paged.js](https://pagedjs.org), and the PDF has exactly the pages you see.
- **Themes and styling.** A set of themes (same data, CSS only), font pairs, and a Style panel with sliders for colors, sizes and spacing. Save a look as your own theme.
- **Edit anywhere.** Use the form on the left, double-click text in the preview, or ask Claude.
- **Claude built in.** An MCP server exposes every editing tool, so Claude Code (or Claude Desktop) can write, tailor and review your CV. The in-app chat forwards to your Claude Code session.
- **History and compare.** Every change is saved. Checkpoints, restore, and a visual diff against the master CV, a past version or a PDF you already sent.
- **Import.** PDF, DOCX or plain text; Claude splits it into blocks.

## Getting started

Needs Node 24+ and Chrome (or Chromium/Edge/Brave) for PDF export.

```bash
npm install
npm start        # http://localhost:4747
```

On first start the app asks where to keep your data (default `~/Documents/cvder`). Your CV, history and exported PDFs live there, not in the repo.

## Using it with Claude

The repo's `.mcp.json` registers the `cvder` MCP server for Claude Code, so a Claude Code session in this folder can edit the CV directly. Run `/cv-listen` in that session to answer messages from the in-app chat.

For another MCP client:

```json
{ "mcpServers": { "cvder": { "command": "node", "args": ["--experimental-strip-types", "/full/path/to/cvder/src/mcp.ts"] } } }
```

## Scripts

```bash
npm test           # type check (tsc) + tests
npm run typecheck  # type check only
npm run shots      # render every theme to PNG with headless Chrome
```

The code is TypeScript run directly by Node (type stripping, no build step); the editor's `public/app.ts` is served with its types stripped.

## Project layout

- `src/` – data model (`types.ts`), data store, tools (shared by the UI, MCP and chat), renderer, server, MCP server
- `themes/` – one CSS file per theme, plus shared base and style options
- `public/` – the editor
- `guides/` – default rules Claude follows when writing, tailoring, reviewing and importing
