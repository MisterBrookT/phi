// The blocks of the chat, from one source (brook 2026-12-27: "for style, one source of truth", "the steps block should align with the
// other block on width"). His message, cards, questions, calls and the message box take these; no block has its own number for them.
// The steps line and the red line have no box: their words stand at the edge, as an answer's. tests/remote/web/flow-run-line.test.mjs
// measures every kind at 1920, 1180 and 402.
// Two exceptions brook asked to keep: on a phone his message is a bubble at the right (03-chat.ts), and the message box has its own
// shape inside the shared edges (06-composer.ts).
export default String.raw`:root{
/* the screen's or pane's edge to a block */--block-edge:20px;
/* a block's edge to its text */--block-inset:15px;
--block-radius:0;
/* below each block */--block-gap:1lh;
/* the least height of a line that can be pressed; an answer in its place has it too */--block-line:36px;
/* the steps of paddings and gaps, an icon, a row with an icon, a row for a finger, a thin line */--space:4px;--icon:16px;--row:28px;--touch:44px;--hairline:1px;
--block-hover:var(--pill);--block-selected:var(--tab-active-background)}
@media(pointer:coarse){:root{--block-line:var(--touch)}}
`;
