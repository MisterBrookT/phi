// The styles of the chat (Settings > Appearance > Density), as data: how each one shows the blocks of core/chat-blocks.ts. A new
// style is one more entry. No other file of the page names a style (tests/remote/web/flow-chat-blocks.test.mjs).
//   run       open = every step in place with its output; line = one line, its steps in the inspector's Steps tab
//   failure   own = a line under the run; run = the run shows it
//   question  own = under the run; run = in its place among the run's steps
export const STYLES = {
	concise: { label: "Concise", run: "line", failure: "own", question: "own" },
	verbose: { label: "Verbose", run: "open", failure: "run", question: "run" },
};
/** Until this device knows what the Mac has saved. */
export const FIRST_STYLE = "verbose";
