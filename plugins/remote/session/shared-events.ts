// What the session's other plugins tell the phone page: a question opened or closed, a background job changed. Both names of each
// event are heard (core/both-names.ts). Used by ../index.ts.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { BACKGROUND_CHANGED } from "../../core/background-state.ts";
import { emitBoth, onBoth } from "../../core/both-names.ts";
import { openQuestions, QUESTION_ANSWER, QUESTION_CLOSE, QUESTION_OPEN, type OpenQuestion } from "../../core/question-events.ts";

/** A question only announced on the bus (a picker outside core/question-events.ts's registry) still shows; it is answered
 *  through the bus. Returns those that are open now. */
export function sharedEvents(pi: Pick<ExtensionAPI, "events">, on: { changed: () => void; closed: (id: string) => void }): () => OpenQuestion[] {
	const busOnly = new Map<string, OpenQuestion>();
	onBoth(pi.events, QUESTION_OPEN, data => {
		const d = data as Partial<OpenQuestion> | undefined, id = d?.id ? String(d.id) : "";
		if (id && !openQuestions().some(q => q.id === id)) busOnly.set(id, { ...d as OpenQuestion, id, answer: answer => emitBoth(pi.events, QUESTION_ANSWER, { id, answer }), cancel: () => {} });
		on.changed();
	});
	onBoth(pi.events, QUESTION_CLOSE, data => {
		const id = String((data as { id?: unknown } | undefined)?.id);
		busOnly.delete(id); on.closed(id); on.changed();
	});
	onBoth(pi.events, BACKGROUND_CHANGED, () => on.changed());
	return () => [...busOnly.values()];
}
