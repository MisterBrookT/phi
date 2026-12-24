// The terminal view in the middle of today's page (js/44-term-middle.ts).
export default String.raw`.term-view{flex:1;min-height:0;display:flex;flex-direction:column;position:relative}.term-view[hidden],body.ws-other #termView,.ws-other-pane.term-on>.chat{display:none}
body.term-middle #chat,body.term-middle #toBottom,body.term-middle:not(.term-write) #form:not(:has(>#composerStatus:not([hidden]))),body.term-middle:not(.term-write) #form>:not(#composerStatus){display:none!important}
/* A short status ("Pasting image") floats over the terminal, so it never changes the terminal's size. */body.term-middle:not(.term-write) #form{position:absolute;left:0;right:0;bottom:0;z-index:3;pointer-events:none;text-align:center}
.term-back{position:absolute;top:8px;right:12px;z-index:5;min-height:32px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text);font-family:var(--font-ui);font-size:var(--size)}.term-back[hidden]{display:none}
.term-stage{flex:1;min-height:0;position:relative;margin:10px 12px;overflow:hidden}.term-one{position:absolute;inset:0;outline:none}.term-one[hidden]{display:none}
.term-note{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:10px;text-align:center;color:var(--muted);font-family:var(--font-ui);font-size:var(--size)}.term-note[hidden]{display:none}.term-note p{margin:0}
.term-note button,.term-keys button{min-height:36px;padding:0 14px;border:1px solid var(--line);border-radius:8px;background:none;color:var(--text);font:inherit}
.term-keys button{flex:none}.term-keys{display:none;overflow-x:auto;scrollbar-width:none;gap:8px;padding:0 12px calc(env(safe-area-inset-bottom) + 8px);font-family:var(--font-ui);font-size:var(--size)}@media(pointer:coarse){.term-keys{display:flex}/* As high as the focused pane, which has the key row: a focus switch changes no size. */.term-side .term-stage{margin-bottom:calc(env(safe-area-inset-bottom) + 54px)}}
`;
