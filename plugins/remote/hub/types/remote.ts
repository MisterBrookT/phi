export type { RemoteSnapshot } from "../../session/types.ts";
export interface RemotePrompt { text: string; images: { mimeType: string; data: string }[]; mode?: "steer" | "followUp" | "quiet"; cid?: string; brook?: true }
export interface RemoteAbort { abort: true }
export interface RemoteCommand { command: string }
export interface RemoteAction { action: "reload" | "new" | "compact" | "close" | "delete" | "model" | "cycleModel" | "thinking" | "answer" | "rewind"; value?: string }
export interface RemoteQuestion { id: string; question: string; context?: string; options: { label: string; description?: string }[]; questions?: { header: string; question: string; context?: string; options: { label: string; description?: string }[] }[] }
