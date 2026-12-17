#!/usr/bin/env node
// Waits for messages from the cvder in-app chat and prints them, one block per message.
//   --stream  keep running (for the Monitor tool); without it, exit after the first batch.
const BASE = process.env.CVDER_URL || `http://localhost:${process.env.CVDER_PORT || 4747}`;
const stream = process.argv.includes("--stream");
let warned = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function format(m: { id: number; text: string; variant?: string | null; focus?: { id?: string; label?: string } | null }): string {
  const head = [`CVDER CHAT #${m.id}`];
  if (m.variant) head.push(`variant=${m.variant}`);
  if (m.focus?.id) head.push(`focus=${m.focus.id}${m.focus.label ? ` (${m.focus.label})` : ""}`);
  return `${head.join(" | ")}\n${m.text}\n-- answer with chat_reply (replyTo: ${m.id})`;
}

while (true) {
  try {
    const r = await fetch(`${BASE}/api/chat/next?wait=50`);
    const { messages } = await r.json();
    warned = false;
    if (messages.length) {
      console.log(messages.map(format).join("\n\n"));
      if (!stream) process.exit(0);
    }
  } catch {
    if (!warned) console.error(`cvder server not reachable at ${BASE}; retrying…`);
    warned = true;
    await sleep(3000);
  }
}
