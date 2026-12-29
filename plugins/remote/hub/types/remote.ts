export type { RemoteQuestion, RemoteSnapshot } from "../../session/types.ts";
export interface RemotePrompt { text: string; images: { mimeType: string; data: string }[]; mode?: "steer" | "followUp" | "quiet"; cid?: string; brook?: true }
export interface RemoteAbort { abort: true }
export interface RemoteCommand { command: string }
export interface RemoteAction { action: "reload" | "new" | "compact" | "close" | "delete" | "model" | "cycleModel" | "thinking" | "answer" | "rewind" | /** From the hub only (hub/pi-agent.ts). */ "sleep"; value?: string }
