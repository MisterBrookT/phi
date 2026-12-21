// brook 2026-12-15 (code audit item 10): the hub's input boundary. A request body and a Mac plugin's question are unknown
// until checked here; the rest of remote-hub.ts works on the checked shapes.
import type { IncomingMessage } from "node:http";
import type { RemoteQuestion } from "./types/remote.ts";

const bodyLimit = 2_000_000;
/** A JSON request body: an object whose fields are unknown until checked (brook 2026-12-15, code audit item 10). */
export type Body = Record<string, unknown>;
export async function body(req: IncomingMessage): Promise<Body> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > bodyLimit) throw new Error("body too large");
    chunks.push(chunk);
  }
  const v: unknown = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  return v && typeof v === "object" && !Array.isArray(v) ? v as Body : {};
}

/** A question as a Mac plugin sends it: checked field by field by validQuestion. */
type QuestionIn = { id?: unknown; header?: unknown; question?: unknown; context?: unknown; options?: unknown; questions?: unknown } | undefined;
type OptionIn = { label?: unknown; description?: unknown } | undefined;
const optionsOf = (x: unknown, n: number) => (Array.isArray(x) ? x as OptionIn[] : []).slice(0, n).map(o => ({ label: String(o?.label ?? "").slice(0, 200), description: o?.description ? String(o.description).slice(0, 400) : undefined }));

export function validQuestion(x: unknown): RemoteQuestion | undefined {
  const q = x as QuestionIn;
  if (!q || typeof q.id !== "string" || typeof q.question !== "string" || !Array.isArray(q.options)) return undefined;
  return { id: q.id.slice(0, 200), question: q.question.slice(0, 4000), ...(typeof q.context === "string" && q.context.trim() ? { context: q.context.slice(0, 2000) } : {}),
    options: optionsOf(q.options, 12), ...multiQuestions(q.questions) };
}

/** Several questions in one card (2-4), trimmed like the single form. */
export function multiQuestions(qs: unknown): { questions?: RemoteQuestion["questions"] } {
  if (!Array.isArray(qs) || qs.length < 2) return {};
  return { questions: (qs as QuestionIn[]).slice(0, 4).map(q => ({ header: String(q?.header ?? "").slice(0, 40), question: String(q?.question ?? "").slice(0, 2000), ...(q?.context ? { context: String(q.context).slice(0, 2000) } : {}), options: optionsOf(q?.options, 6) })) };
}

