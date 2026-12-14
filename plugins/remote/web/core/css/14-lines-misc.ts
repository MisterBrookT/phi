// Phone page CSS, verbatim, in page order (split, brook 11-10).
export default String.raw`/* No status dots (design.md: calm first). State is said in words. */.dot,.helper .dot,.tl-pdot,.ln-dot{display:none!important}
body.cmd-held [data-num]{position:relative}body.cmd-held [data-num]::after{content:attr(data-num);position:absolute;right:44px;top:50%;transform:translateY(-50%);font-size:var(--size);font-weight:600;color:var(--muted);background:var(--field);border:1px solid var(--line);border-radius:6px;padding:1px 6px;pointer-events:none}

/* Loops of a line run by another session: one quiet sub-row each. */
.ln-loops{list-style:none;margin:4px 0 0;padding:0;display:grid;gap:2px;font-size:var(--size);color:var(--muted)}.ln-loops b{font-weight:500;color:var(--text)}.ln-loops small{display:block;margin-left:0}
/* Sidebar v2 (brook 11-23, like otty): no heading words; two small icons on top (settings, new); one flat list of rows: icon, name, a small muted path; the open row is a soft card. */
.list-head{display:flex;align-items:center;justify-content:space-between;padding:0 2px 6px}
.head-btn{display:inline-grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:10px;background:none;color:var(--muted)}
.head-btn .ic{width:18px;height:18px}
#sessions .row-wrap{border-radius:var(--tab-radius);margin:1px 0}
/* brook 11-25: icon, name, status and ... share one vertical centre. */
#sessions .row{align-items:center;gap:9px;padding:8px 2px 8px 10px;min-height:40px}
#sessions .row b{font-size:var(--size);font-weight:500}
#sessions .row small{font-size:var(--size-sm);opacity:.85}
#sessions .row-ic{width:16px;height:16px;color:var(--muted);stroke-width:1.7}
#sessions .row-ic.emoji{display:inline-grid;place-items:center;font-size:var(--size);line-height:1}
#sessions .row-wrap.on .row-ic{color:var(--text)}
#sessions .row-more{height:40px;opacity:0}
#sessions .row-wrap:hover .row-more,#sessions .row-wrap.on .row-more,body.kbd #sessions .row-more{opacity:.6}
@media (hover:none){#sessions .row-more{opacity:.45}}
.row-count{margin:0 4px 0 auto;color:var(--muted);font-size:var(--size);font-variant-numeric:tabular-nums}
.row-count[hidden]{display:none}
.icon-pick{display:flex;flex-wrap:wrap;gap:4px;padding:4px 8px 10px}
.actions .icon-pick button{display:inline-grid;place-items:center;width:40px;min-height:40px;padding:0;border-radius:10px;font-size:var(--size)}
.actions .icon-pick button[aria-checked="true"]{background:var(--pill)}
`;
