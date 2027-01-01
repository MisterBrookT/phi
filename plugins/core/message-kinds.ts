// brook 12-10 (repo split, PR 2): automatic inputs a plugin writes into a session (4u's "[4u: ...]" batches, reviews,
// taps) are a message kind it registers here; the base (remote delivery, inject, the phone's message cards) asks the
// registry and names no plugin. On globalThis: each plugin loads its own copy of this module, and the hub process
// loads the plugins' hub.ts, which register theirs too.
export interface MessageKind {
	/** The card tint and Pi customType suffix ("foryou" -> card class mc-foryou). */
	id: string;
	/** The box label on the Mac and the card header on the phone ("4u"). */
	label: string;
	/** Matches the text of an input of this kind (it is automatic, not brook's own message). */
	match: RegExp;
	/** The Pi customType its injections use. */
	customType: string;
	/** One quiet line for a batch, or undefined when the text is shown as it is. */
	summary: (text: string) => string | undefined;
	/** Inputs that wait while /talk is on, if an add-on has it (core/inject.ts asks). */
	holdInTalk?: RegExp;
}
const kinds = (): Map<string, MessageKind> => ((globalThis as any).__phiMessageKinds ??= new Map());
/** Register (or, after a /reload, replace) a kind. */
export const registerMessageKind = (k: MessageKind): void => { kinds().set(k.id, k); };
/** The kind of an input text, if a plugin registered one that matches. */
export const messageKindOf = (text: string): MessageKind | undefined => [...kinds().values()].find(k => k.match.test(text));
/** The kind whose injections use this customType. */
export const messageKindFor = (customType: string): MessageKind | undefined => [...kinds().values()].find(k => k.customType === customType);
