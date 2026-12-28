// The rows and words of the accounts phi manages, from the facts pi-x's command gives (`accounts.mjs facts`). Per account one plain state, what
// is left and when it is back; per provider one line for the bottom of the sidebar. Times stay numbers: the page may be in another time zone.
// `act` is the one mark for "brook must sign in".
export type Status = "ok" | "low" | "used" | "signedOut" | "wrongEmail" | "unknown";
export interface Fact {
	provider: string; state: "ok" | "unknown" | "signedOut" | "wrongEmail" | "needsOwnFolder"; used?: boolean; backAt?: number; left?: number;
	windows: { name: string; left: number; resetsAt?: number }[]; readAt?: number; plan?: string; email?: string; signedInAs?: string; endsAt?: number; problem?: string;
}
export interface Row extends Omit<Fact, "state" | "used" | "problem"> { id: string; label: string; status: Status; text: string; act: boolean; endsSoon?: boolean; signingIn?: boolean }

/** Amber under this much left; a login's end is said from three days before. */
const LOW = 20, ENDS_SOON_MS = 3 * 86_400_000;
const OUT = { signedOut: "Signed out", wrongEmail: "Signed in with another email", needsOwnFolder: "Needs its own sign-in" } as const;

function said(f: Fact): Pick<Row, "status" | "text" | "act"> {
	if (f.state === "signedOut" || f.state === "wrongEmail" || f.state === "needsOwnFolder") return { status: f.state === "wrongEmail" ? "wrongEmail" : "signedOut", text: OUT[f.state], act: true };
	if (f.used) return { status: "used", text: "Used up", act: false };
	if (f.left === undefined) return { status: "unknown", text: "No reading yet", act: false };
	return { status: f.left < LOW ? "low" : "ok", text: `${f.left > 0 ? Math.max(1, Math.round(f.left)) : 0}% left`, act: false };
}
export function accountRow(id: string, label: string, fact: Fact, signingIn: boolean, now = Date.now()): Row {
	const { state: _state, used: _used, problem: _problem, ...f } = fact;
	return { ...f, id, label, ...said(fact), ...(f.endsAt !== undefined ? { endsSoon: f.endsAt - now < ENDS_SOON_MS } : {}), ...(signingIn ? { signingIn } : {}) };
}
/** A provider's best account that works now, since that is the one with room; else the one that is back first. */
export function providerLine(provider: string, name: string, rows: Row[]) {
	const works = rows.filter(r => ["ok", "low", "unknown"].includes(r.status)).sort((a, b) => (b.left ?? -1) - (a.left ?? -1));
	const best = works[0] ?? rows.filter(r => r.status === "used").sort((a, b) => (a.backAt ?? Infinity) - (b.backAt ?? Infinity))[0], out = rows.filter(r => r.act).length, of = { provider, name, act: out > 0, out };
	return best ? { ...of, status: best.status, text: best.text, ...(best.left !== undefined ? { left: best.left } : {}), ...(best.backAt ? { backAt: best.backAt } : {}) } : { ...of, status: "signedOut", text: "Sign in" };
}
