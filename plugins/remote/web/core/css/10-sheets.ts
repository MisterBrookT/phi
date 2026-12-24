// Phone page CSS, verbatim, in page order (split, brook 11-10).
export default String.raw`
.model-sheet [data-model-scope][aria-pressed="true"]{font-weight:700;text-decoration:underline;text-underline-offset:.25em}
.model-sheet [data-model][aria-checked="true"] b::after{content:"  ✓";color:var(--muted)}
.levels{display:flex;flex-wrap:wrap;gap:8px;padding:4px 16px 16px}
.actions .levels button{display:inline-block;width:auto;min-height:44px;padding:6px 12px;border:1px solid var(--line);border-radius:16px;font-size:var(--size)}
.appearance-sheet .levels button{min-height:44px}.appearance-sheet .levels button[aria-checked="true"],.actions .levels button[aria-checked="true"]{background:var(--accent);color:var(--bg);border-color:var(--accent)}
/* 12-25: .app is one layer under the inspector (z 5), so at iPad width the inspector covered the sheet's right edge. An open sheet lifts the app. */
.app:has(.actions-shade:not([hidden])){z-index:20}
.actions-shade{position:fixed;inset:0;background:color-mix(in srgb,var(--palette-shadow) 18%,transparent);z-index:20}
.actions{position:fixed;left:12px;right:12px;bottom:calc(140px + var(--keyboard-offset,0px) + env(safe-area-inset-bottom));max-width:720px;margin:auto;background:var(--bg);border-radius:18px;box-shadow:0 10px 40px color-mix(in srgb,var(--palette-shadow) 20%,transparent);overflow:hidden;z-index:21}
.actions.model-sheet{top:calc(var(--safe-top) + 62px);bottom:auto;max-height:70vh;overflow:auto}
.actions p{margin:0;padding:12px 16px;color:var(--muted);font-size:var(--size)}
.actions button{display:block;width:100%;text-align:left;padding:12px 16px;min-height:56px;border-top:1px solid var(--line);color:var(--text)}
.actions button small{display:block;color:var(--muted);font-size:var(--size);margin-top:2px}
.actions button:disabled{opacity:.4}
.stop,.send{width:34px;height:34px;flex:none;display:grid;place-items:center;border-radius:50%;background:var(--accent);color:var(--bg)}.stop svg{fill:currentColor;stroke:none}.send svg{stroke-width:2.1}.send:disabled{background:var(--pill);color:var(--muted)}
.shade{position:fixed;inset:0;background:color-mix(in srgb,var(--palette-shadow) 18%,transparent);opacity:0;pointer-events:none;transition:opacity .3s;z-index:2}
`;
