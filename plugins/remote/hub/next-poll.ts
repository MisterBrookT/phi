// A Pi's long poll (GET /agent/<id>/next): what is queued for it, at once or as soon as something comes. What an answer carried
// is kept until the Pi's next poll names it (send-queue.ts).
import type { IncomingMessage, ServerResponse } from "node:http";
import { quietly } from "../../core/stale.ts";
import type { sendQueue } from "./send-queue.ts";

const pollMs = 25_000;
interface Row<P> { id: string; prompts: P[]; handed?: P[]; waiter?: (prompts: P[]) => void }
interface Poll<P, R extends Row<P>> { session: R; url: URL; res: ServerResponse<IncomingMessage>; queue: ReturnType<typeof sendQueue<P>>; row: (id: string) => R | undefined; /** The hub has a question for the Pi (older-ask.ts); `answer` takes it along. */ asked: () => boolean; answer: (prompts: P[]) => void }

export function nextPoll<P, R extends Row<P>>({ session, url, res, queue, row, asked, answer }: Poll<P, R>): void {
	const id = session.id, got = url.searchParams.get("got")?.split(",").filter(Boolean), confirms = got !== undefined;
	queue.confirm(session, got);
	if (session.prompts.length) { const prompts = queue.next(session); answer(prompts); queue.handedOut(session, prompts, confirms); return; }
	if (asked() || url.searchParams.get("wait") === "0") { answer([]); return; } // wait=0 is a peek (tests)
	session.waiter?.([]);
	let finished = false;
	const finish = (prompts: P[]) => {
		if (finished) return;
		finished = true;
		clearTimeout(timer);
		const now = row(id); // each PUT makes a new row, which took this poll along; none = archived or deleted meanwhile
		if (now?.waiter === finish) now.waiter = undefined;
		// The Mac's poll went away (sleep, network change): keep its prompts for the next poll instead of dropping them.
		if (!res.destroyed && !res.writableEnded) { answer(prompts); if (now && prompts.length) queue.handedOut(now, prompts, confirms); }
		else if (now && prompts.length) { now.prompts.unshift(...prompts); queue.save(now); }
	};
	const timer = setTimeout(quietly(() => finish([])), pollMs);
	session.waiter = finish;
	res.on("close", quietly(() => finish([])));
}
