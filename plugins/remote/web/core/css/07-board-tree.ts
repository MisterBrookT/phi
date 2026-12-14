// brook 12-13 (phi-personal docs/agents.md step 6): the Board tab's tree (core/js/07b-board-tree.ts), one stylesheet for both
// pages: today's inspector section 'board' and the new page's details view.
export default String.raw`.board-tree{display:flex;flex-direction:column;gap:1px;font-size:var(--size-sm)}
.bt-row{display:flex;align-items:baseline;gap:6px;min-width:0;padding:3px 6px 3px calc(6px + var(--depth,0) * 14px);border-radius:6px;color:var(--text);white-space:nowrap}
.bt-row b{font-weight:500;flex:none;max-width:70%;overflow:hidden;text-overflow:ellipsis}.bt-row>span{min-width:0;overflow:hidden;text-overflow:ellipsis}.bt-row[data-session]{cursor:pointer}.bt-row[data-session]:hover{background:var(--tab-hover-background)}
.bt-role,.bt-todo,.bt-busy,.bt-note,.bt-run{color:var(--muted)}.bt-role{font-size:.92em}.bt-note{white-space:normal;font-size:.92em}.bt-run span{overflow:hidden;text-overflow:ellipsis}.bt-run.done{opacity:.6}
.bt-asks{color:var(--accent);font-weight:600}.bt-needs{margin-bottom:6px}.bt-needs h4{margin:2px 6px 4px;font-size:inherit;font-weight:600;color:var(--accent)}.bt-empty{color:var(--muted);padding:2px 6px;white-space:normal}
`;
