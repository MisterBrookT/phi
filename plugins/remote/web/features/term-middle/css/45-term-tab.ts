// Today's page, the inspector's Terminal tab (js/45-term-tab.ts): it fills the inspector, has its own width (dragged like the
// inspector's, but as wide as the page allows) and covers the page on a phone.
export default String.raw`.term-ask{margin:0 0 6px;padding:0 4px;font-size:var(--size-sm);color:var(--text)}.term-ask[hidden]{display:none}.term-go{min-height:32px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:none;color:var(--text);font:inherit}@media(pointer:coarse){.term-go{min-height:44px}}body.insp-term .inspector:not([hidden]){display:flex;flex-direction:column;overflow:hidden}body.insp-term #inspWork{flex:1;min-height:0}body.insp-term #inspTerm{flex:1;min-height:0;margin:0;display:flex;flex-direction:column}#inspTerm>h2{display:none}
.term-tab .term-stage{margin:6px 0}.term-tab .term-note{top:52px}
.term-pick{display:flex;gap:4px;flex:none}.term-pick button{min-height:36px;min-width:0;padding:0 10px;border:0;border-radius:8px;background:none;color:var(--muted);font-size:var(--size-sm);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.term-pick button[aria-pressed=true],.term-keys button[aria-pressed=true]{background:var(--tab-active-background);color:var(--text)}
@media(pointer:coarse){.term-pick button{min-height:44px}.term-tab .term-keys{padding:0}.term-tab .term-keys button{min-height:44px}}.term-pick .term-close{display:none;flex:none}
@media(max-width:760px){body.insp-term .inspector{width:100vw}.term-pick .term-close{display:block}}
@media(min-width:761px){body.insp-term{--insp-w:min(var(--term-w,600px),86vw)}}@media(min-width:1000px){body.insp-term{--insp-w:min(var(--term-w,600px),calc(100vw - 580px))}}
`;
