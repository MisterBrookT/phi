// /side: what the page and the session both need to know of a side chat (remote/session/side.ts, web/features/side).
export const SIDE_NAME = "Side chat";
/** A side chat is named from its question. Plain JS in the body: the page embeds this function's source. */
export function sideTitle(question: string): string {
	const line = question.trim().split("\n")[0].replace(/\s+/g, " ");
	if (line.length <= 48) return line || "Side chat";
	const cut = line.slice(0, 48), space = cut.lastIndexOf(" ");
	return (space > 24 ? cut.slice(0, space) : cut) + "…";
}
