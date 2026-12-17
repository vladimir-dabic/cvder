// MCP server (stdio): exposes the same CV tools to Claude (Claude Code, Claude Desktop, ...).
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { toolDefs, runTool } from "./tools.ts";

const BASE = process.env.CVDER_URL || `http://localhost:${process.env.CVDER_PORT || 4747}`;

// Only for the terminal session: answer a message from the in-app chat.
const chatReply = {
  name: "chat_reply",
  description:
    "Answer the user in the cvder in-app chat (the browser). Use it for every CVDER CHAT message you receive from scripts/listen.ts, after making the changes. Short, in English, plain text.",
  input_schema: {
    type: "object",
    properties: { text: { type: "string" }, replyTo: { type: "integer", description: "The CVDER CHAT # you are answering." } },
    required: ["text"],
    additionalProperties: false,
  },
};

async function sendReply(input: { text: string; replyTo?: number }) {
  const r = await fetch(`${BASE}/api/chat/reply`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return { ok: true, id: data.id };
}

const server = new Server(
  { name: "cvder", version: "0.1.0" },
  {
    capabilities: { tools: {} },
    instructions:
      "cvder keeps a CV as structured data: a master CV (profile + sections of items) and job-specific variants that hide items and override wording. Call get_cv first to see ids. Keep the master CV truthful and complete; tailor to a job ad in a variant (create_variant, set_hidden, update_item with variant). The user previews it at http://localhost:4747. Messages from the in-app chat arrive via scripts/listen.ts (see /cv-listen); answer them with chat_reply. When the message names a variant, edits for 'this CV' go to that variant; never invent facts. Before writing, tailoring, reviewing or importing, read the matching guide (list_guides / get_guide): they are the user's own rules. For the look, a theme is only a starting point: tweak it with set_style (header alignment, accent color, density, name size, section titles, dates, bullets) and set_font, and offer save_theme; check the result with `npm run shots`. The user thinks in documents: the master CV and each variant (a job version) with its own PDF file name (list_documents, set_file_name; duplicate with create_variant copyFrom). Before big changes save a checkpoint (save_checkpoint), like the user's Save button. To see what changed (vs the master CV, a History point or a PDF that was sent), use compare_cv and list_exports.",
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [...toolDefs, chatReply].map(({ name, description, input_schema }) => ({ name, description, inputSchema: input_schema })),
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  try {
    const args = req.params.arguments || {};
    const result = req.params.name === "chat_reply" ? await sendReply(args as { text: string; replyTo?: number }) : await runTool(req.params.name, args);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (e) {
    return { isError: true, content: [{ type: "text", text: String((e as Error).message || e) }] };
  }
});

await server.connect(new StdioServerTransport());
