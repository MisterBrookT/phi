import { MARK_DARK, MARK_LIGHT } from "../../../themes/working-mark.ts";

// Today's page, the steps of a run as a line (js/46-steps.ts): one quiet line per run in the chat, a timeline in the inspector.
// Edge and gap: core/css/04-blocks.ts; the block under the mouse: core/css/00-theme.ts. The comet and the timeline follow Roam
// (rows/working-mark.module.css, stand-ins/timeline.module.css; license in js/46-steps.ts).
export default String.raw`:root{--mark-light:url(${MARK_LIGHT});--mark-dark:url(${MARK_DARK})}
.density-wait #messages{opacity:0}
.step-run{position:relative;isolation:isolate;display:flex;align-items:center;gap:1ch;width:100%;height:var(--block-line);margin:0 0 var(--block-gap);padding:0;border:0;background:none;color:var(--muted);font:inherit;font-size:var(--size);text-align:left}.step-run:disabled{cursor:default}
/* The block behind a line that opens its steps (--hover-*, core/css/00-theme.ts): it reaches past the words at both ends, so they stay where they are. Touch has no hover: only while pressed. */
.step-run::before{content:"";position:absolute;z-index:-1;inset:calc(var(--space)/2) calc(-1*var(--hover-reach));border-radius:var(--hover-radius);transition:background-color var(--hover-time)}.step-run[aria-pressed=true]::before{background:var(--hover-open)}.step-run:focus-visible{outline:0}.step-run:enabled:is(:focus-visible,:active)::before{background:var(--hover-fill)}@media(hover:hover){.step-run:enabled:hover::before{background:var(--hover-fill)}}
.step-run>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.step-run b,.step-title b{font-weight:650}
.step-run em{flex:none;margin-left:1ch;font-style:normal;font-size:var(--size-sm)}.step-run small{flex:none;margin-left:auto;font-size:var(--size-sm);color:inherit;font-variant-numeric:tabular-nums}/* Room for "59m 59s": a longer time does not move the words. */.step-run.live small{min-width:7ch;text-align:right}
/* At rest a line has no box: its words start and its arrow ends where an answer's text does (the arrow's drawing stops 9/24 before its icon does). */.step-run .step-go{flex:none;opacity:.6;margin-right:calc(var(--icon)*-1/3)}.step-run[aria-pressed=true]{color:var(--text)}@media(hover:hover){.step-run:enabled:hover{color:var(--text)}.step>button:hover{background:var(--hover-fill)}}
.step-run.step-bad{color:var(--palette-error)}@media(hover:hover){.step-run.step-bad:hover{color:color-mix(in srgb,var(--palette-error),var(--text) 35%)}}.step-run.live>span{color:var(--text)}.step-run:has(+.step-bad){margin-bottom:0}.step-run.gone{visibility:hidden}
.step-mark{flex:none;width:var(--icon);height:var(--icon);background:var(--palette-mark) 0 0/auto 100% no-repeat;animation:comet .8s steps(20) infinite}@keyframes comet{to{background-position-x:calc(var(--icon)*-20)}}@media(prefers-reduced-motion:reduce){.step-mark{animation:none!important}}
/* An answer with no step before it stands where its line was: the same height, its first words where the line's were. */
.msg.assistant.alone{min-height:var(--block-line)}.alone>.bubble{padding-top:calc((var(--block-line) - 1lh)/2)}
/* The Steps tab: a timeline, an icon per step and a line from each to the next. */
.step{position:relative;padding-bottom:calc(var(--space)*2);font-size:var(--size)}.step:not(:last-child)::before{content:"";position:absolute;left:calc(var(--space) + var(--icon)/2 - var(--hairline)/2);top:calc(var(--row) + var(--hairline));bottom:calc(-1*var(--hairline));width:var(--hairline);background:var(--line)}
.step>button{display:grid;grid-template-columns:var(--icon) minmax(0,1fr) auto var(--icon);column-gap:calc(var(--space)*2);align-items:center;width:100%;min-height:var(--row);padding:var(--space);border:0;border-radius:var(--hover-radius);background:none;color:var(--text);font:inherit;font-size:inherit;line-height:calc(var(--space)*5);text-align:left;transition:background-color var(--hover-time)}.step>button:is(:focus-visible,:active){outline:0;background:var(--hover-fill)}
.step>button>.ic{width:var(--icon);height:var(--icon);color:var(--muted)}.step-title,.step-more{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.step-more{grid-column:2/-1;font-size:var(--size-sm);color:var(--muted)}
.step-end{display:flex;gap:1ch;font-size:var(--size-sm);color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}.step>button>.step-fold{transition:transform .2s}.step>button[aria-expanded=true]>.step-fold{transform:rotate(180deg)}
.step.bad>button>.step-kind,.step.bad .step-end>span:first-child{color:var(--palette-error)}.step.live>button>.step-kind{color:var(--text);animation:breathe 1s ease-in-out infinite alternate}@keyframes breathe{to{opacity:.4}}
.step-of.cmd{font-family:var(--font-mono)}.step.bad .step-out{background:var(--tool-error)}.step.bad .step-body h3:last-of-type{color:var(--palette-error)}
.step-body{display:grid;gap:var(--space);padding:var(--space) calc(var(--space)*6) calc(var(--space)*2) var(--row)}.step-body h3{margin:var(--space) 0 0;font:inherit;font-size:var(--size-sm);color:var(--muted)}
.step pre{margin:0;padding:calc(var(--space)*2);border-radius:var(--block-radius);background:var(--field);max-height:50vh;overflow:auto;font-family:var(--font-mono);font-size:var(--size-sm);white-space:pre-wrap;overflow-wrap:anywhere}.step-thought{margin:0;font-size:var(--size-sm);line-height:1.5;color:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere}
.step pre :is(ins,del){text-decoration:none}.step pre del{color:var(--palette-error)}.step pre ins{color:var(--palette-ok)}
@media(max-width:760px){.step-body{padding:var(--space) 0 calc(var(--space)*2)}.step:has(>button[aria-expanded=true])::before{content:none}}
@media(pointer:coarse){.step>button{min-height:var(--touch)}.step:not(:last-child)::before{top:calc(50% + var(--icon));bottom:calc(-1*var(--space)*2)}}
`;
