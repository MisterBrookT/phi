// New page CSS: layout only for what the keys open (brook 12-13). Two panes of a split (term/script/08-keys.ts): pane a
// left of / above pane b, the divider at --split-at; ⌘⇧↩ zooms the focused one. Colours come from the theme's variables.
export default String.raw`
body.split .term.pane-a,body.split .term.pane-b{visibility:visible}
body.split:not(.split-down) .term.pane-a{right:calc(100% - var(--split-at) + var(--container-pad))}
body.split:not(.split-down) .term.pane-b{left:calc(var(--split-at) + var(--container-pad))}
body.split.split-down .term.pane-a{bottom:calc(100% - var(--split-at) + var(--container-pad))}
body.split.split-down .term.pane-b{top:calc(var(--split-at) + var(--container-pad))}
body.split .term.pane-a:not(.pane-focus),body.split .term.pane-b:not(.pane-focus){opacity:.65}
body.split.split-zoom .term.pane-a,body.split.split-zoom .term.pane-b{inset:0 var(--container-pad) var(--container-pad);opacity:1}
body.split.split-zoom .term:not(.pane-focus){visibility:hidden}
`;
