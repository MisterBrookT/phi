import type { IncomingMessage } from "node:http";
export interface TransportHub { port: number; token: string; log(line: string): void }
export interface TransportStatus { state: "up" | "down" | "off"; detail?: string; url?: string }
export interface TransportProbe { path: string; origin?: string }
export interface TransportDeploy { inputs: RegExp; script: string; kv: string }
export interface Transport {
  name: string; label: string;
  start?(hub: TransportHub): Promise<void> | void; stop?(): void; retire?(): void; linked?(maxMs?: number): Promise<void>;
  status(): Promise<TransportStatus>; url(): Promise<string>;
  pairUrl(hub: { port: number; token: string }): Promise<string>;
  paired(): boolean;
  auth?(req: Pick<IncomingMessage, "headers" | "socket">): Promise<boolean>;
  cors?(origin: string): boolean;
  probe?(): Promise<TransportProbe | undefined>;
  devPages?(): Promise<{ host?: string; ports: number[]; local: string[] } | undefined>;
  deploy?: TransportDeploy;
}
export type TransportFactory = (settings: Record<string, unknown>) => Transport;
