// The new chat's page (core/js/21b-new-chat.ts): the question and the folder over the message box, model and thinking level under it.
// Wide: all of it stands together in the middle of the card. Phone: the box stays at the bottom, above the keyboard.
export default String.raw`.nc{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(var(--space)*2);min-height:100%;text-align:center}
.nc h1{margin:0;font:600 calc(var(--size)*1.5)/1.3 var(--font-heading)}.nc p{margin:0}.nc-in{display:flex;align-items:center;max-width:100%;color:var(--muted)}
/* A line without a box: at rest only its words, the block behind it under the mouse (--hover-*, 00-theme.ts). */
.nc-pick{display:inline-flex;align-items:center;gap:var(--space);min-width:0;min-height:var(--row);padding:0 calc(var(--space)*2);border-radius:var(--hover-radius);color:inherit;font:inherit;transition:background-color var(--hover-time)}
.nc-pick b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;color:var(--text)}.nc-pick svg,.nc-row svg{flex:none;opacity:.6}
.nc-pick[aria-expanded=true]{background:var(--hover-open)}.nc-pick:is(:focus-visible,:active){outline:0;background:var(--hover-fill)}@media(hover:hover){.nc-pick:hover{background:var(--hover-fill);color:var(--text)}}
.nc-in .nc-pick{margin-left:var(--space)}.nc-why b{color:var(--palette-link)}
.nc-why{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;color:var(--palette-error);overflow-wrap:anywhere}
.nc-foot{gap:var(--space)}.nc-foot [data-nc=level]{flex:none}.nc-foot .nc-pick span{overflow:hidden;text-overflow:ellipsis;white-space:pre}.nc-foot i{font-style:normal}@media(max-width:760px){.nc-foot i{display:none}}.nc-set span{padding:0 calc(var(--space)*2)}.pi-footer .nc-foot{padding-top:var(--space)}
.new-chat :is(#todoBar,#helpers,#steers,#phoneWaits){display:none}
.new-chat-ask #messages{height:100%}
.nc-menu{position:fixed;z-index:21;display:flex;flex-direction:column;width:min(400px,calc(100vw - 24px));padding:var(--space);overflow:hidden;outline:0;background:var(--panel-background);border:var(--hairline) solid var(--panel-border);border-radius:var(--token-radius);box-shadow:var(--palette-card-shadow);color:var(--text);font:var(--size)/1.4 var(--font-ui)}
.nc-search{flex:none;min-height:var(--row);margin-bottom:var(--space);padding:var(--space) calc(var(--space)*2);border:0;border-bottom:var(--hairline) solid var(--line);outline:0;background:none;appearance:none}
.nc-search::placeholder{color:var(--muted)}.nc-list{min-height:0;overflow-y:auto}.nc-row{display:flex;align-items:center;gap:calc(var(--space)*2);width:100%;min-height:var(--row);padding:var(--space) calc(var(--space)*2);border-radius:var(--hover-radius);text-align:left}
.nc-row span{flex:none;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nc-row small{display:flex;flex:1;min-width:0;white-space:nowrap;color:var(--muted);font-size:var(--size-sm)}.nc-row :is(i,em){overflow:hidden;text-overflow:ellipsis;font-style:normal}.nc-row i{min-width:0}.nc-row em{flex:none;max-width:80%}.nc-row svg{margin-left:auto}
.nc-row[aria-selected=true]{background:var(--hover-open)}.nc-row:is(:focus-visible,:active){outline:0;background:var(--hover-fill)}@media(hover:hover){.nc-row:hover{background:var(--hover-fill)}}.nc-note{margin:0;padding:calc(var(--space)*2);color:var(--muted)}
/* A model: its whole name, then its provider small. Under an open session's models: its levels in one line, then the ways on. */
.nc-row:not([data-act=path]) span{flex:0 1 auto;max-width:none}.nc-row:not([data-act=path]) em{max-width:none}.nc-row[data-act=model] small{flex:none}.nc-row[aria-disabled],.nc-level[aria-disabled]{opacity:.4}
.nc-end:not(:empty){flex:none;margin-top:var(--space);padding-top:var(--space);border-top:var(--hairline) solid var(--line)}
.nc-levels{display:flex;flex-wrap:wrap;align-items:center;padding:0 var(--space)}.nc-levels small{flex:0 0 100%;padding:var(--space) var(--space) 0;color:var(--muted);font-size:var(--size-sm)}
.nc-level{flex:1 0 auto;min-height:var(--row);padding:0 var(--space);border-radius:var(--hover-radius);font-size:var(--size-sm)}.nc-level[data-on]{font-weight:600;box-shadow:inset 0 0 0 var(--hairline) currentColor}
.nc-level[aria-selected=true]{background:var(--hover-open)}@media(hover:hover){.nc-level:hover{background:var(--hover-fill)}}
@media(pointer:coarse){.nc-pick,.nc-row,.nc-level,.nc-search{min-height:var(--touch)}}
@media(min-width:761px){.new-chat-ask .card{justify-content:center;padding-bottom:12vh}.new-chat-ask #chat{flex:0 1 auto;height:auto;padding-bottom:calc(var(--space)*3)}.new-chat-ask #messages{height:auto}.new-chat-ask .composer{background:none;padding-inline:max(var(--block-edge),calc((100% - 720px)/2))}}
`;
