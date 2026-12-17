// Phone page CSS, verbatim, in page order (split, brook 11-10).
export default String.raw`/* No status dots (design.md: calm first). State is said in words. */.dot,.helper .dot,.tl-pdot,.ln-dot{display:none!important}
/* Otty's ⌘N hint (brook 12-17, measured from the running app at 2x): only while ⌘ is held, plain '⌘1' text, 10px, the row's text colour, right-aligned 11px in, no box. */body.cmd-held [data-num]{position:relative}body.cmd-held [data-num] .state{visibility:hidden}body.cmd-held [data-num]::after{content:'⌘' attr(data-num);position:absolute;right:12px;top:50%;transform:translateY(-50%);font-size:var(--size-number);font-weight:400;line-height:1;color:inherit;pointer-events:none}

/* Loops of a line run by another session: one quiet sub-row each. */
.ln-loops{list-style:none;margin:4px 0 0;padding:0;display:grid;gap:2px;font-size:var(--size);color:var(--muted)}.ln-loops b{font-weight:500;color:var(--text)}.ln-loops small{display:block;margin-left:0}
/* Sidebar v2 (brook 11-23, like otty): no heading words; two small icons on top (settings, new); one flat list of rows: icon, name, a small muted path; the open row is a soft card. */
/* brook 12-16: the two header buttons copy Otty's title-bar buttons, measured on otty-title-center.png (2x): 26x24, radius 6,
   2 px apart, right-aligned; a 16 px Lucide glyph, stroke 2; tertiary at rest, [tab.hover] fill + primary on hover, [tab.active]
   fill when pressed; the native title is the tooltip. A clear 44 px touch area sits around the visible box (::before). */
.list-head{display:flex;align-items:center;justify-content:flex-end;gap:2px;min-height:44px;padding:0 2px}
.head-btn{position:relative;display:inline-grid;place-items:center;width:26px;height:24px;padding:0;border:0;border-radius:6px;background:none;color:var(--faint)}
.head-btn::before{content:"";position:absolute;inset:-10px -1px}
.head-btn .ic{width:16px;height:16px;stroke-width:2}
@media(hover:hover){.list-head .head-btn:hover{background:var(--tab-hover-background);color:var(--text)}}
.list-head .head-btn:active{background:var(--tab-active-background);color:var(--text)}
#sessions .row-wrap{border-radius:var(--tab-radius);margin:1px 0}
/* brook 11-25: icon, name, status and ... share one vertical centre. */
#sessions .row{align-items:center;gap:9px;padding:8px 2px 8px 10px;min-height:40px}
#sessions .row b{font-size:var(--size);font-weight:500}
#sessions .row small{font-size:var(--size-sm);opacity:.85}
#sessions .row-more{height:40px;opacity:0}
#sessions .row-wrap:hover .row-more,#sessions .row-wrap.on .row-more,body.kbd #sessions .row-more{opacity:.6}
@media (hover:none){#sessions .row-more{opacity:.45}}
.row-count{margin:0 4px 0 auto;color:var(--muted);font-size:var(--size);font-variant-numeric:tabular-nums}
.row-count[hidden]{display:none}
`;
