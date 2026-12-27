import { AUTO_DARK, themeMode } from "../../../core/css/00-theme.ts";
import { themeFiles } from "../../../themes/index.ts";
import { MARK_DARK, MARK_LIGHT } from "./working-mark.ts";

// Today's page, the steps of a run as a line (js/46-steps.ts): one quiet line per run in the chat, a timeline in the inspector.
// Edge, inset, radius, gap, hover and selected colour: core/css/04-blocks.ts. The comet and the timeline follow Roam
// (rows/working-mark.module.css, stand-ins/timeline.module.css; license in js/46-steps.ts).
const dark = Object.keys(themeFiles).filter(n => themeMode(themeFiles[n]) === "dark").map(n => `[data-theme="${n}"]`).join(",");
const darkAuto = themeMode(themeFiles[AUTO_DARK]) === "dark" ? `@media(prefers-color-scheme:dark){:root:not([data-theme]) .step-mark{background-image:url(${MARK_DARK})}}` : "";
export default String.raw`.density-wait #messages{opacity:0}
.step-run{display:flex;align-items:center;gap:1ch;width:100%;height:var(--block-line);margin:0 0 var(--block-gap);padding:0 var(--block-inset);border:0;border-radius:var(--block-radius);background:none;color:var(--muted);font:inherit;font-size:var(--size);text-align:left}.step-run:disabled{cursor:default}
.step-run>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.step-run b,.step-title b{font-weight:650}
.step-run em{flex:none;margin-left:1ch;font-style:normal;font-size:var(--size-sm)}.step-run small{flex:none;margin-left:auto;font-size:var(--size-sm);color:var(--muted);font-variant-numeric:tabular-nums}
.step-run .step-go{flex:none;opacity:.6}.step-run[aria-pressed=true]{background:var(--block-selected);color:var(--text)}@media(hover:hover){.step-run:enabled:not([aria-pressed=true]):hover,.step>button:hover{background:var(--block-hover)}}
.step-run.step-bad{color:var(--palette-error)}.step-run.live>span{color:var(--text)}.step-run:has(+.step-bad){margin-bottom:0}.step-run.gone{visibility:hidden}
.step-mark{flex:none;width:var(--icon);height:var(--icon);background:url(${MARK_LIGHT}) 0 0/auto 100% no-repeat;animation:comet .8s steps(20) infinite}:root:is(${dark}) .step-mark{background-image:url(${MARK_DARK})}${darkAuto}@keyframes comet{to{background-position-x:calc(var(--icon)*-20)}}@media(prefers-reduced-motion:reduce){.step-mark{animation:none!important}}
/* An answer with no step before it stands where its line was: the same height, its first words where the line's were. */
.msg.assistant.alone{min-height:var(--block-line)}.alone>.bubble{padding-top:calc((var(--block-line) - 1lh)/2)}
/* The Steps tab: a timeline, an icon per step and a line from each to the next. */
.step{position:relative;padding-bottom:calc(var(--space)*2);font-size:var(--size)}.step:not(:last-child)::before{content:"";position:absolute;left:calc(var(--space) + var(--icon)/2 - var(--hairline)/2);top:calc(var(--row) + var(--hairline));bottom:calc(-1*var(--hairline));width:var(--hairline);background:var(--line)}
.step>button{display:grid;grid-template-columns:var(--icon) minmax(0,1fr) auto var(--icon);column-gap:calc(var(--space)*2);align-items:center;width:100%;min-height:var(--row);padding:var(--space);border:0;border-radius:var(--block-radius);background:none;color:var(--text);font:inherit;font-size:inherit;line-height:calc(var(--space)*5);text-align:left}
.step>button>.ic{width:var(--icon);height:var(--icon);color:var(--muted)}.step-title,.step-more{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.step-more{grid-column:2/-1;font-size:var(--size-sm);color:var(--muted)}
.step-end{display:flex;gap:1ch;font-size:var(--size-sm);color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}.step>button>.step-fold{transition:transform .2s}.step>button[aria-expanded=true]>.step-fold{transform:rotate(180deg)}
.step.bad>button>.step-kind,.step.bad .step-end>span:first-child{color:var(--palette-error)}.step.live>button>.step-kind{color:var(--text);animation:breathe 1s ease-in-out infinite alternate}@keyframes breathe{to{opacity:.4}}
.step-body{display:grid;gap:var(--space);padding:var(--space) calc(var(--space)*6) calc(var(--space)*2) var(--row)}.step-body h3{margin:var(--space) 0 0;font:inherit;font-size:var(--size-sm);color:var(--muted)}
.step pre{margin:0;padding:calc(var(--space)*2);border-radius:var(--block-radius);background:var(--field);max-height:50vh;overflow:auto;font-family:var(--font-mono);font-size:var(--size-sm);white-space:pre-wrap;overflow-wrap:anywhere}.step-thought{margin:0;font-size:var(--size-sm);line-height:1.5;color:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere}
.step pre :is(ins,del){text-decoration:none}.step pre del{color:var(--palette-error)}.step pre ins{color:var(--palette-ok)}
@media(max-width:760px){.step-body{padding:var(--space) 0 calc(var(--space)*2)}.step:has(>button[aria-expanded=true])::before{content:none}}
@media(pointer:coarse){.step>button{min-height:var(--touch)}.step:not(:last-child)::before{top:calc(50% + var(--icon));bottom:calc(-1*var(--space)*2)}}
`;
