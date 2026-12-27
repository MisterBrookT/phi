// Today's page: the stopped sessions under the live ones (features/stopped-list/js/45-stopped-list.ts). Quiet, no spinner, no color but an error's.
export default String.raw`#stopped[hidden]{display:none}#stopped h3{margin:0;padding:14px 10px 2px;font-size:var(--size-sm);font-weight:600;color:var(--muted)}
.stopped-row{display:flex;align-items:center;gap:4px;border-radius:8px}.stopped-main{flex:1;min-width:0;min-height:44px;padding:7px 10px;text-align:left;border-radius:8px}
.stopped-main b,.stopped-main small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.stopped-main b{font-weight:400;color:var(--muted)}.stopped-main small{font-size:var(--size-sm);color:var(--muted)}.stopped-main small.bad{color:var(--palette-error);white-space:normal}
/* One line high: a folder that does not fit wraps out of sight as a whole, and a screen reader still has it. */.stopped-main small.when{white-space:normal;height:1lh}.when span{white-space:nowrap}
.stopped-go,.stopped-all{flex:none;min-height:44px;padding:0 10px;border-radius:8px;font-size:var(--size-sm);color:var(--muted)}
@media(hover:hover){.stopped-row:hover,.stopped-go:hover,.stopped-all:hover{background:var(--hover-fill)}}:is(.stopped-main,.stopped-go,.stopped-all):is(:active,:focus-visible){outline:0;background:var(--hover-fill)}
/* With a mouse, Resume comes with it or with the keyboard, over the end of the two lines, which fade under it: nothing moves. */
@media(min-width:761px) and (hover:hover) and (pointer:fine){.stopped-row{position:relative}.stopped-go{position:absolute;right:0;top:0;bottom:0;opacity:0;transition:opacity .1s}
.stopped-row:is(:hover,:has(:focus-visible)) .stopped-go{opacity:1;color:var(--text)}.stopped-row:is(:hover,:has(:focus-visible)):has(.stopped-go) .stopped-main>*{-webkit-mask-image:linear-gradient(to left,transparent 58px,black 78px);mask-image:linear-gradient(to left,transparent 58px,black 78px)}}
`;
