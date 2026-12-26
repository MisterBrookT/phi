import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** The title of the dialog an extension has open in Pi's terminal ("" without one), undefined when none is open. */
export function trackDialog(pi: ExtensionAPI, changed: (ctx: ExtensionContext) => void): () => string | undefined {
	let dialog: string | undefined;
	pi.on("ui_prompt_start", (e, ctx) => { dialog = (e.title ?? "").replace(/\s+/g, " ").slice(0, 160); changed(ctx); });
	pi.on("ui_prompt_end", (_e, ctx) => { dialog = undefined; changed(ctx); });
	return () => dialog;
}
