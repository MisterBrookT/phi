// The styles of the chat (Settings > Appearance > Density), as data: how each one shows the blocks of core/chat-blocks.ts. A new
// style is one more entry. No other file of the page names a style (tests/remote/web/flow-chat-blocks.test.mjs).
// The references for how they look (brook 12-27: "one is like pi, one is like pi roam"): Pi's own terminal for verbose, Roam's Standard for concise.
//   run      open = every step in place: a thought's text, a call with its output; line = one line, its steps in the inspector's Steps tab
//   failure  own = a line under the run; run = the run shows it
//   working  what says that Pi works, and what it waits for. row = a row of its own under the chat; line = the run's line
export const STYLES = {
	concise: { label: "Concise", run: "line", failure: "own", working: "line" },
	verbose: { label: "Verbose", run: "open", failure: "run", working: "row" },
};
/** Until this device knows what the Mac has saved. */
export const FIRST_STYLE = "verbose";
