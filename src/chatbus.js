// In-app chat as a proxy to your open Claude Code terminal session.
// The browser posts messages here; the terminal session picks them up through
// scripts/listen.js (long-poll) and answers with the chat_reply MCP tool.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(process.env.CVDER_DATA_DIR || path.join(root, "data"), "chat.json");
const KEEP = 500;

let log = [];
try {
  log = JSON.parse(fs.readFileSync(FILE, "utf8"));
} catch {}
let nextId = log.reduce((m, x) => Math.max(m, x.id), 0) + 1;
let listenerSeen = 0; // last time a listener polled
let waiters = []; // pending long-poll responses

function persist() {
  log = log.slice(-KEEP);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(log, null, 1));
}

export function status() {
  const busy = log.some((m) => m.role === "user" && m.delivered && !m.answered);
  return { connected: Date.now() - listenerSeen < 40_000 || waiters.length > 0, busy };
}

export function messages(after = 0) {
  return log.filter((m) => m.id > after);
}

export function post({ text, variant, focus }) {
  if (!text?.trim()) throw new Error("Empty message");
  const m = { id: nextId++, role: "user", text: text.trim(), variant: variant || null, focus: focus || null, ts: Date.now() };
  log.push(m);
  persist();
  flush();
  return m;
}

export function reply({ text, replyTo }) {
  if (!text?.trim()) throw new Error("Empty reply");
  for (const m of log) if (m.role === "user" && m.delivered && (!replyTo || m.id <= replyTo)) m.answered = true;
  const m = { id: nextId++, role: "claude", text: text.trim(), ts: Date.now() };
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
  const w = waiters.shift();
  for (const m of p) m.delivered = true;
  persist();
  clearTimeout(w.timer);
  w.resolve(p);
}

/** Long-poll for undelivered user messages. Resolves [] after waitMs. */
export function next(waitMs = 25_000, signal) {
  listenerSeen = Date.now();
  return new Promise((resolve) => {
    const w = { resolve };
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
