// Phone page CSS for the todo bar (brook 11-25: todo kept; the shared helpers and the row alignment rule live in core/css/08-helpers.ts).
export default String.raw`.todo-bar{margin:0 0 4px;border:0;border-radius:0;background:none;font-size:var(--size)}/* Plain text: count and the current item, nothing around it (brook 11-02). */#form .todo-bar summary{min-height:1.5em;padding:0;font-size:var(--size);color:var(--muted);line-height:1.5}.todo-bar .todo-count,.todo-bar .todo-now{font:inherit;color:inherit;font-weight:400}
.todo-bar summary{display:flex;gap:8px;align-items:center;min-height:40px;padding:0 12px;list-style:none;cursor:pointer}
.todo-bar summary::-webkit-details-marker{display:none}
.todo-count{flex:none;font-weight:600;font-variant-numeric:tabular-nums}.todo-now{flex:1;min-width:0;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.todo-list{margin:0;padding:2px 12px 10px;list-style:none;max-height:38vh;overflow:auto}
.todo-list li{display:flex;gap:8px;padding:5px 0;line-height:1.35}
.todo-list li::before{content:"";flex:none;width:14px}.todo-list li .td-n{flex:none;color:var(--muted);font-variant-numeric:tabular-nums}
.todo-list li.active::before{content:">";color:var(--text)}.todo-list li.active{font-weight:600}
.todo-list li.done::before{content:"✓"}.todo-list .td-after{color:var(--muted)}.todo-list li.done{color:var(--muted);text-decoration:line-through}
`;
