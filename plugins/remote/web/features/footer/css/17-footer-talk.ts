// Phone page CSS, verbatim, in page order (split, brook 11-10).
export default String.raw`

.pi-footer{max-width:none;margin:0;padding:2px 0 0;font:var(--size)/1.55 var(--font-mono);color:var(--muted)}
.pi-footer .pf-row{display:flex;align-items:center;gap:16px;white-space:nowrap;min-height:20px}
.pi-footer .pf-talk{flex:none;max-width:50%;overflow:hidden;text-overflow:ellipsis;margin-left:-6px}.pi-footer .pf-path,.pi-footer .pf-stat{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.pi-footer .pf-model:hover{color:var(--text)}
/* brook 12-20: one line at every width; the script drops pieces to fit, CSS ellipsis is only the last resort. */.pi-footer .pf-row{overflow:hidden}.pi-footer .pf-model{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pi-footer .pf-path{flex:0 3 auto}.pi-footer .pf-measure{position:absolute;visibility:hidden;white-space:pre}
.msg.steer-line{color:var(--muted);opacity:.75;font-size:var(--size);white-space:pre-wrap;overflow-wrap:anywhere;margin:2px 0}

.pi-footer .pf-model{margin-left:auto;background:none;border:0;padding:0;font:inherit;color:var(--muted);cursor:pointer}
/* brook 12-20: the iPhone shows the same one footer line as the Mac and iPad, with fewer pieces. */@media(max-width:760px){.pi-footer .pf-row{gap:10px}}/* One temporary-status row above the input, like the Working line; always reserves its line so the chat never shifts. */.status-row{display:flex;align-items:center;gap:8px;min-height:1.5em;margin:0 4px 4px;color:var(--muted);font-size:var(--size);line-height:1.5}.status-row .sr-t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.status-row.idle{display:none}#phoneWaits:not(.st-spin) .spin{display:none}/* brook 11-09 20:05: the first glyph of the status and "4u N" rows share one left x; no blank band under "4u N" (its bottom rule plus the input rule read as an empty row). */#form .live-strip{border-bottom:0;margin-bottom:0}#form .live-strip .lv-h{margin-left:var(--text-x,4px);padding-left:0}#form .live-strip .lv-h .lv-fold{padding-left:0}#phoneWaits .spin{color:var(--muted)}.sr-card{cursor:pointer}.status-row .sr-act{flex:none;min-height:1.5em;padding:0 6px;border:0;background:none;color:var(--muted);font:inherit;cursor:pointer}.status-row .sr-act:hover{color:var(--text)}.live-strip:has(> .sr-card:only-child){margin:0;border:0}/* Same braille dots as the Mac Working loader (80 ms); fixed width so nothing jitters. */.spin{display:inline-block;width:1.2ch;text-align:center;font-family:var(--font-mono);color:var(--accent)}
/* brook 12-04: iPad and monitor use the same pill as the iPhone (ChatGPT-like), centred at the reading width. */
@media(min-width:761px){
.composer{background:var(--bg);padding:6px 24px 8px}
.composer>.box,.composer>.pi-footer{max-width:calc(var(--size) * 720 / 14);margin-left:auto;margin-right:auto}
}

`;
