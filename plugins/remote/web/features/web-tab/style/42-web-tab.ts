// New page: the web and file tab kinds' own styles (the frame's look is term/style). Reader typography follows today's
// reader view (features/files/css): a readable measure, 16px or more, airy lines.
export default String.raw`
.term.kind-web,.term.kind-file{inset:0;display:flex;flex-direction:column}
.web-bar{display:flex;align-items:center;gap:8px;height:36px;padding:0 8px;flex:none;color:var(--muted)}
.web-url{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;height:24px;line-height:24px;padding:0 10px;border-radius:var(--tab-radius);background:var(--field-background);font-size:var(--ui-font-sm)}
.open-out{color:var(--accent);padding:4px 8px;border-radius:6px;flex:none}.open-out:hover{background:var(--tab-hover-background)}
.web-box,.pv-box{flex:1;min-height:0;overflow:auto;position:relative;-webkit-overflow-scrolling:touch}
/* Glass Dark: the page sits in a rounded glass pane like a chat tab (term/style); Floating Card and the phone: flush, a line under the bar in Floating Card. */
.web-box{margin:var(--pane-inset);margin-top:0;border-radius:var(--pane-radius);border:var(--pane-border);border-top:var(--web-sep);box-shadow:var(--pane-shadow)}
@media (max-width:700px){.web-box{margin:0;border-radius:0;border:0;border-top:var(--web-sep);box-shadow:none}}
.web-frame,.pv-frame{border:0;width:100%;height:100%;display:block;background:#fff}
.pv-box{padding:16px}.pv-box:focus{outline:none}.web-box>.reader,.web-box>.pv-note,.web-box>.open-out{margin-left:16px;margin-right:16px}
.pv-note{color:var(--muted)}
.pv-code{margin:0;font:13px/1.5 "JetBrains Mono",Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--text)}
.pv-doc{max-width:46em;margin:0 auto;line-height:1.6;color:var(--text)}.pv-doc img{max-width:100%}.pv-doc a,.reader-body a{color:var(--accent)}
.pv-doc h1,.pv-doc h2,.pv-doc h3{line-height:1.25;color:var(--text)}.pv-doc code{font:0.92em "JetBrains Mono",Menlo,monospace}
.pv-doc pre{padding:10px 12px;border-radius:8px;background:var(--field-background);overflow:auto}.pv-doc blockquote{margin:0 0 1em;padding-left:12px;border-left:3px solid var(--line);color:var(--muted)}
.pv-table{border-collapse:collapse}.pv-table td{border:1px solid var(--line);padding:2px 6px}
.pv-image{display:block;max-width:100%;margin:0 auto;image-rendering:auto}.pv-media{display:block;max-width:100%;margin:0 auto}
.pv-box .document-page{margin:0 auto 16px;max-width:900px}.pv-box .document-page img{display:block;width:100%;height:auto;background:#fff;border-radius:4px}
.reader{max-width:34em;margin:0 auto;padding:16px 4px 48px;font-size:max(16px,var(--otty-font,13px));line-height:1.6;color:var(--text);overflow-wrap:anywhere}
.reader-site,.reader-by{color:var(--muted);margin:0 0 6px}.reader h1{font-size:1.6em;line-height:1.2;margin:0 0 10px}
.reader-body p{margin:0 0 1em}.reader-body img{display:block;max-width:100%;height:auto;margin:1.2em auto;border-radius:6px}
.reader-body pre{overflow:auto}.reader-foot{margin-top:36px;padding-top:16px;border-top:1px solid var(--line)}
`;
