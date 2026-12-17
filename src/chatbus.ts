// In-app chat as a proxy to your open Claude Code terminal session.
// The browser posts messages here; the terminal session picks them up through
// scripts/listen.ts (long-poll) and answers with the chat_reply MCP tool.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { dataDir } from "./workspace.ts";

export interface ChatMessage {
  id: number;
  role: "user" | "claude";
  text: string;
  ts: number;
  variant?: string | null;
  focus?: unknown;
  display?: string;
  delivered?: boolean;
  answered?: boolean;
}
interface Waiter {
  resolve: (messages: ChatMessage[]) => void;
  timer?: ReturnType<typeof setTimeout>;
}

const chatFile = () => path.join(dataDir(), "chat.json");
const KEEP = 500;

let log: ChatMessage[] = [];
let nextId = 1;
/** (Re)load the chat log from the current workspace. */
export function reload() {
  try {
    log = JSON.parse(fs.readFileSync(chatFile(), "utf8"));
  } catch {
    log = [];
  }
  nextId = Math.max(nextId, log.reduce((m, x) => Math.max(m, x.id), 0) + 1);
}
reload();
let listenerSeen = 0; // last time a listener polled
let waiters: Waiter[] = []; // pending long-poll responses

function persist() {
  log = log.slice(-KEEP);
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(chatFile(), JSON.stringify(log, null, 1));
}

export function status() {
  const busy = log.some((m) => m.role === "user" && m.delivered && !m.answered);
  return { connected: Date.now() - listenerSeen < 40_000 || waiters.length > 0, busy };
}

export function messages(after = 0) {
  return log.filter((m) => m.id > after);
}

export function post({ text, variant, focus, display }: { text?: string; variant?: string | null; focus?: unknown; display?: string }): ChatMessage {
  if (!text?.trim()) throw new Error("Empty message");
  const m: ChatMessage = { id: nextId++, role: "user", text: text.trim(), variant: variant || null, focus: focus || null, ts: Date.now() };
  if (display) m.display = String(display); // short text shown in the browser instead of the full message
  log.push(m);
  persist();
  flush();
  return m;
}

export function reply({ text, replyTo }: { text?: string; replyTo?: number }): ChatMessage {
  if (!text?.trim()) throw new Error("Empty reply");
  for (const m of log) if (m.role === "user" && m.delivered && (!replyTo || m.id <= replyTo)) m.answered = true;
  const m: ChatMessage = { id: nextId++, role: "claude", text: text.trim(), ts: Date.now() };
  log.push(m);
  persist();
  return m;
}

export function clear() {
  log = [];
  persist();
}

function pending() {
  return log.filter((m) => m.role === "user" && !m.delivered);
}

function flush() {
  const p = pending();
  if (!p.length || !waiters.length) return;
  const w = waiters.shift()!;
  for (const m of p) m.delivered = true;
  persist();
  clearTimeout(w.timer);
  w.resolve(p);
}

/** Long-poll for undelivered user messages. Resolves [] after waitMs. */
export function next(waitMs = 25_000, signal?: AbortSignal): Promise<ChatMessage[]> {
  listenerSeen = Date.now();
  return new Promise((resolve) => {
    const w: Waiter = { resolve };
    const done = () => {
      waiters = waiters.filter((x) => x !== w);
      listenerSeen = Date.now();
      resolve([]);
    };
    w.timer = setTimeout(done, waitMs);
    // If the listener disconnects, don't hand it messages it will never see.
    signal?.addEventListener("abort", () => { clearTimeout(w.timer); done(); });
    waiters.push(w);
    flush();
  });
}
