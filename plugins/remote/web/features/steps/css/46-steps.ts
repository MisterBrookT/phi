// Today's page, the steps at density precise (js/46-steps.ts): one quiet line per run in the chat, a timeline in the inspector.
export default String.raw`.density-wait #messages{visibility:hidden}.step-run{display:flex;align-items:baseline;gap:1ch;width:calc(100% + 24px);min-height:36px;margin:0 -12px 14px;padding:8px 12px;border:0;border-radius:8px;background:none;color:var(--muted);font:inherit;font-size:var(--size);text-align:left}
.step-run>span,.step button>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.step button>span{flex:1}.step-run small,.step button small{display:flex;gap:2ch;flex:none;font-size:var(--size-sm);color:var(--muted)}.step-run small{margin-left:1ch}.step-run i{font-style:normal}
.step-run .step-go{flex:none;align-self:center;opacity:.6}.step-run[aria-pressed=true]{background:var(--tab-active-background);color:var(--text)}@media(hover:hover){.step-run:not([aria-pressed=true]):hover,.step button:hover{background:var(--pill)}}
.step-run.step-bad,.step-bad small{color:var(--palette-error)}.step-run.live>span{color:var(--text)}.step-run:has(+.step-bad){margin-bottom:0}
.step{border-bottom:1px solid var(--line)}.step button{display:flex;align-items:baseline;gap:10px;width:100%;min-height:34px;padding:7px 8px;border:0;background:none;color:var(--text);font:inherit;font-size:var(--size-sm);text-align:left}.step b{flex:0 0 auto;min-width:52px;font-weight:600}
.step.bad b,.step.bad button>span,.step.bad small span{color:var(--palette-error)}.step pre{margin:0 8px 8px;padding:8px 10px;border-radius:8px;background:var(--field);max-height:50vh;overflow:auto;font-family:var(--font-mono);font-size:var(--size-sm);white-space:pre-wrap;overflow-wrap:anywhere}
.step pre :is(ins,del){text-decoration:none}.step pre del{color:var(--palette-error)}.step pre ins{color:var(--palette-ok)}
@media(pointer:coarse){.step-run,.step button{min-height:44px;padding-top:12px;padding-bottom:12px}}
`;
