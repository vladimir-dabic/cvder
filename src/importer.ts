// Turns an uploaded CV (PDF, DOCX, TXT/MD or pasted text) into plain text for Claude to structure.
import { getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

const MAX_BYTES = 15 * 1024 * 1024;

export async function toText({ name = "", data, text }: { name?: string; data?: string; text?: string }): Promise<string> {
  if (text?.trim()) return clean(text);
  if (!data) throw new Error("Nothing to import: add a file or paste text.");
  const buf = Buffer.from(data, "base64");
  if (buf.length > MAX_BYTES) throw new Error("File is too large (max 15 MB).");
  const ext = name.toLowerCase().split(".").pop() || "";
  if (ext === "pdf" || buf.subarray(0, 5).toString() === "%PDF-") {
    const t = await pdfText(buf);
    if (!t.trim()) throw new Error("This PDF has no text layer (a scan?). Paste the text instead.");
    return clean(t);
  }
  if (ext === "docx") return clean((await mammoth.extractRawText({ buffer: buf })).value);
  if (["txt", "md", "markdown", "text"].includes(ext)) return clean(buf.toString("utf8"));
  throw new Error(`Unsupported file type ".${ext}". Use PDF, DOCX, TXT or paste the text.`);
}

// Rebuild lines from text positions: a new line when the baseline moves, a space for gaps on the same line.
async function pdfText(buf: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const pages: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    let out = "", lastY: number | null = null, lastEnd: number | null = null;
    for (const it of items) {
      if (!("str" in it)) continue;
      const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || 10;
      if (lastY !== null && Math.abs(y - lastY) > h * 0.5) out += Math.abs(y - lastY) > h * 1.8 ? "\n\n" : "\n";
      else if (lastEnd !== null && x - lastEnd > h * 0.2 && !/\s$/.test(out) && it.str && !/^\s/.test(it.str)) out += " ";
      out += it.str;
      if (it.hasEOL) out += "\n";
      lastY = y;
      lastEnd = x + (it.width || 0);
    }
    pages.push(out);
  }
  return pages.join("\n\n");
}

function clean(t: string): string {
  return t.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
