// New page: the Health tab kind's own styles. A table scrolls inside its box, never the page.
export default String.raw`
.hl{position:absolute;inset:0;overflow:auto;padding:12px 16px calc(16px + env(safe-area-inset-bottom));font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--fg,#1d1d1f);background:var(--bg,#fff)}
.hl-nav{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;position:sticky;top:-12px;padding:8px 0;background:inherit}
.hl-nav button,.hl-again button{border:1px solid rgba(127,127,127,.3);border-radius:8px;background:none;color:inherit;font:inherit;padding:4px 10px;cursor:pointer}
.hl-nav button[aria-pressed=true]{background:rgba(127,127,127,.18)}
.hl h3{font-size:13px;margin:14px 0 4px}.hl h3.red{color:#e5484d}.hl pre{margin:0;white-space:pre-wrap}
.hl-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%}
.hl table{border-collapse:collapse;white-space:nowrap}.hl th,.hl td{text-align:left;padding:3px 10px 3px 0;border-bottom:1px solid rgba(127,127,127,.15)}
.hl td a{color:inherit;text-decoration:underline;cursor:pointer}
@media (max-width:699px){.hl{padding:10px;font-size:12px}}
`;
