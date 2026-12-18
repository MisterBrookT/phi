// Settings, both pages (features/settings/js/20-settings.ts draws it). Otty's own settings window, measured headless from
// ~/.phi/otty-ref/otty-settings.html (otty-settings-values.md): 212 px section column (padding 48 10 10, 28 px search pill,
// 34 px nav buttons, radius 9, gap 10, 20 px icons), content padding 44.25 28 28, breadcrumb at top 14, 22/28 section title,
// 12 px cards with 44 px rows (padding 10 16, gap 16), 12/15 labels, 11/15 descriptions, 1 px hairlines inset 16, 28 px
// select pills with chevrons-up-down, 38x22 toggles. Colours come from the theme's variables (text mixed into the surface),
// Otty's numbers where phi has none. The dialog box is the page's own (#sheet on the old page, #settings>.sheet on the new).
export default String.raw`:root{--set-fs:var(--otty-font);--set-fs-h1:calc(var(--otty-font)*22/13);--set-fs-lbl:calc(var(--otty-font)*12/13);--set-fs-desc:calc(var(--otty-font)*11/13);--set-bg:var(--bg);--set-side:var(--window-surface);--set-card:color-mix(in srgb,var(--text) 4.5%,var(--set-bg));--set-sep:color-mix(in srgb,var(--text) 7.5%,transparent);--set-ctl:color-mix(in srgb,var(--text) 10%,transparent);--set-ctl-hover:color-mix(in srgb,var(--text) 15%,transparent);--set-2nd:color-mix(in srgb,var(--text) 55%,var(--set-bg));--set-on:var(--palette-live);--set-off:color-mix(in srgb,var(--text) 17%,transparent)}
/* Accounts rows, both pages (moved from the old page's 15-split-moved, brook 12-18). Sign in: the accent text button. */
.acct-ring{width:18px;height:18px;flex:none;color:var(--text)}.acct-row{display:flex;align-items:center;gap:10px;min-height:52px;padding:6px 14px;border-top:1px solid var(--line)}.acct-row>svg{flex-shrink:0}.acct-row .acct-tx{flex:1;min-width:0}.acct-row button[data-remove-account]{flex:0 0 auto;width:auto;min-height:40px;padding:0 6px;border:0;background:none;color:var(--muted);font:inherit;font-size:var(--size)}.acct-row:first-child{border-top:0}.acct-tx{display:flex;flex-direction:column;min-width:0}.acct-tx small{color:var(--muted);font-size:var(--size)}.acct-reset{font-style:normal;font-size:var(--size);opacity:.8;margin-left:4px}.acct-row button[data-signin-account]{flex:0 0 auto;width:auto;min-height:40px;padding:0 6px;border:0;background:none;color:var(--accent);font:inherit;font-size:var(--size);font-weight:600}
/* In-row sign-in (brook 12-19, sign in from the iPhone): the steps wrap under the row; green once the check passes. */
.acct-row button[data-signin-close],.acct-row button[data-signin-terminal]{flex:0 0 auto;width:auto;min-height:40px;padding:0 6px;border:0;background:none;color:var(--muted);font:inherit;font-size:var(--size)}
.acct-problem{font-style:normal;font-size:var(--set-fs-desc);line-height:15px;color:var(--palette-warn)}
.acct-row.acct-open{flex-wrap:wrap}.acct-row.acct-ok{box-shadow:inset 3px 0 0 var(--palette-ok)}.acct-row.acct-ok .acct-ring,.acct-flow-ok{color:var(--palette-ok)}
.acct-flow{flex-basis:100%;display:flex;flex-direction:column;gap:8px;min-width:0;padding:2px 0 4px}.acct-flow p{display:flex;align-items:center;gap:10px;min-width:0;margin:0}
.acct-flow-step>span{flex:none;width:44px;color:var(--set-2nd)}.acct-url{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--accent)}
.acct-code{font-family:var(--font-mono);font-weight:600;letter-spacing:.04em;user-select:all}
.acct-row .acct-flow button{flex:none;width:auto;min-height:28px;padding:0 12px;border:0;border-radius:999px;background:var(--set-ctl);color:var(--text);font:inherit;font-size:var(--size)}
.acct-tail{margin:0;max-height:5.5em;overflow:hidden;white-space:pre-wrap;overflow-wrap:anywhere;font-family:var(--font-mono);font-size:var(--size-sm);color:var(--faint)}
.acct-flow-note{color:var(--set-2nd)}.acct-flow-err{color:var(--palette-warn)}.acct-flow-ok{font-weight:600}
.acct-paste{display:flex;gap:8px;margin:0}.acct-paste input{flex:1;min-width:0;height:32px;padding:0 10px;border:0;border-radius:8px;background:var(--set-ctl);color:var(--text);font:inherit;font-size:var(--size)}
:is(#sheet,#settings>.sheet).set-dialog{position:fixed;inset:calc(var(--safe-top) + 10px) 8px calc(8px + env(safe-area-inset-bottom));margin:0;max-width:none;width:auto;height:auto;max-height:none;padding:0;border:0;border-radius:12px;overflow:hidden;background:var(--set-bg);color:var(--text);box-shadow:0 0 0 .5px var(--set-sep),0 24px 70px color-mix(in srgb,var(--palette-shadow) 30%,transparent);-webkit-backdrop-filter:none;backdrop-filter:none;display:flex;flex-direction:column;z-index:25}
#sheet.set-dialog #sheetTitle{display:none}#sheet.set-dialog #sheetBody{flex:1;min-height:0;max-height:none;overflow:hidden;display:flex}
.set-root{flex:1;min-width:0;min-height:0;display:flex;font-family:var(--font-ui);font-size:var(--set-fs);letter-spacing:-.01em;line-height:1.5;color:var(--text);text-align:left}
.set-root button{display:inline-flex;align-items:center;width:auto;min-height:0;margin:0;padding:0;border:0;border-radius:0;background:none;color:inherit;font:inherit;text-align:inherit;box-shadow:none}
.set-root p{margin:0;padding:0;color:inherit;font-size:inherit}.set-root button small{display:inline;margin:0}
.set-root kbd{font:inherit;color:var(--set-2nd)}
.set-nav{display:none}
.set-pane{flex:1;min-width:0;overflow-y:auto;overscroll-behavior:contain;position:relative}
.set-root .set-crumb{display:none}
.set-main{padding:20px 14px 18px}
.set-title{margin:0 0 18px;padding:0 16.5px;font-size:var(--set-fs-h1);line-height:28px;font-weight:500;letter-spacing:0}
.set-sec{margin:0 0 26px}
.set-h{margin:0 0 14px;padding:0 16.5px;font-size:var(--set-fs);line-height:16px;font-weight:500;color:var(--text);letter-spacing:inherit}
.set-card{background:var(--set-card);border-radius:12px;overflow:hidden;padding:0;border:0}
.set-card>*,#shortcutRows>*{position:relative}
.set-card>*+*::before,#shortcutRows>*+*::before{content:"";position:absolute;top:0;left:16px;right:16px;height:1px;background:var(--set-sep);pointer-events:none}
.set-root .set-row,.set-root .setting-row,.set-root .acct-row{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:44px;padding:10px 16px;border:0;border-radius:0;background:none;color:var(--text);font-size:var(--set-fs-lbl);line-height:15px;text-align:left}
.set-root .set-row>p,.set-lbl p{font-size:var(--set-fs-lbl);line-height:15px;color:var(--text)}
.set-lbl{display:flex;flex-direction:column;gap:4px;min-width:0;max-width:68ch}
.set-desc,.set-root .bh-help,.set-root .setting-row small{display:block;font-size:var(--set-fs-desc);line-height:15px;color:var(--set-2nd);margin:0}
.set-root .setting-row:hover{background:color-mix(in srgb,var(--text) 3%,transparent)}
.set-val{font-size:var(--set-fs);color:var(--set-2nd);text-align:right;overflow-wrap:anywhere}
/* The select pill: a native select, Otty's control-btn look. */
.set-sel{position:relative;display:inline-flex;align-items:center;flex:none}
.set-sel select{appearance:none;-webkit-appearance:none;height:28px;min-width:120px;padding:0 30px 0 13px;border:0;border-radius:999px;background:var(--set-ctl);color:var(--text);font:inherit;font-size:var(--set-fs);cursor:pointer}
.set-sel select:hover{background:var(--set-ctl-hover)}.set-sel select:focus-visible{outline:2px solid color-mix(in srgb,var(--set-on) 60%,transparent);outline-offset:1px}
.set-sel .set-chev{position:absolute;right:11px;color:var(--set-2nd);pointer-events:none}
/* A few short values: a segmented pill. */
.set-seg{display:inline-flex;flex:none;padding:2px;gap:0;border-radius:999px;background:var(--set-ctl)}
.set-root .set-seg button{justify-content:center;min-height:24px;padding:0 11px;border-radius:999px;color:var(--set-2nd);font-size:var(--set-fs)}
.set-root .set-seg button[aria-checked="true"]{background:var(--set-ctl-hover);color:var(--text)}
/* The toggle: 38x22 track, 18 px knob 2 px in, macOS blue when on. A wider invisible hit area for touch. */
.set-root .set-tog{position:relative;flex:none;width:38px;height:22px;min-height:22px;border-radius:20px;background:var(--set-off);transition:background .2s cubic-bezier(.4,0,.2,1);cursor:pointer}
.set-root .set-tog::before{content:"";position:absolute;inset:-11px -6px}
.set-root .set-tog::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:var(--palette-white);box-shadow:0 1px 2px color-mix(in srgb,var(--palette-shadow) 20%,transparent);transition:transform .2s cubic-bezier(.4,0,.2,1)}
.set-root .set-tog[aria-checked="true"]{background:var(--set-on)}.set-root .set-tog[aria-checked="true"]::after{transform:translateX(16px)}
.set-root .set-tog:focus-visible{outline:2px solid color-mix(in srgb,var(--set-on) 60%,transparent);outline-offset:2px}
/* Old page's notifications switch, drawn as the same toggle. */
#notify.notify-switch{display:flex;align-items:center;justify-content:space-between;width:100%}#notify .sw{flex:none;width:38px;height:22px;border-radius:20px;background:var(--set-off);position:relative;transition:background .2s cubic-bezier(.4,0,.2,1)}#notify .sw::after{content:'';position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:var(--palette-white);box-shadow:0 1px 2px color-mix(in srgb,var(--palette-shadow) 20%,transparent);transition:transform .2s cubic-bezier(.4,0,.2,1)}#notify[aria-checked="true"] .sw{background:var(--set-on)}#notify[aria-checked="true"] .sw::after{transform:translateX(16px)}#notify small{margin-left:auto;margin-right:12px;color:var(--set-2nd)}
.set-root .sc-key{flex:none;min-height:28px;padding:0 13px;border-radius:999px;background:var(--set-ctl);color:var(--text);font-size:var(--set-fs)}
.set-root .sc-row{flex-wrap:wrap;row-gap:4px}.set-root .sc-row .bh-help{flex-basis:100%;order:3}
.set-root .insp-set-tab input{flex:1;min-width:0}.set-root .insp-set-sec{min-height:36px;padding:4px 16px 4px 28px}.set-root .insp-set-sec span{display:flex;gap:4px}
.set-root .insp-set-sec button,.set-root .insp-set-tab button,.set-root [data-is="add"]{min-height:24px;padding:0 10px;border-radius:999px;background:var(--set-ctl)}
.set-root .pk-rows{flex-direction:column;align-items:stretch}.set-root .pk-rows .setting-row{padding:6px 0;min-height:32px}
.set-root .set-miss,.set-sec:has(>.set-card:empty){display:none}
.set-root .insp-set-tab input{height:28px;padding:0 10px;border:0;border-radius:8px;background:var(--set-ctl);color:var(--text);font:inherit;font-size:var(--set-fs-lbl);font-weight:500}.set-root .insp-set-sec label{display:flex;align-items:center;gap:8px;font-size:var(--set-fs-lbl)}.set-root .insp-set-sec input{accent-color:var(--set-on)}
@media(min-width:761px){
:is(#sheet,#settings>.sheet).set-dialog{inset:0;margin:auto;width:min(900px,calc(100vw - 80px));height:min(640px,calc(100vh - 80px))}
.set-nav{display:flex;flex-direction:column;gap:2px;flex:none;width:212px;padding:48px 10px 10px;overflow-y:auto;background:var(--set-side);box-shadow:inset -.5px 0 0 var(--set-sep)}
.set-search{display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;margin:0 0 12px;border-radius:999px;background:color-mix(in srgb,var(--text) 8%,transparent);color:var(--set-2nd)}
.set-search input{flex:1;min-width:0;height:100%;padding:0;border:0;background:none;color:var(--text);font:inherit;font-size:var(--set-fs);outline:0;-webkit-appearance:none;appearance:none}
.set-search input::placeholder{color:var(--set-2nd)}.set-search input::-webkit-search-cancel-button{display:none}
.set-root .set-nav button{display:flex;align-items:center;gap:10px;height:34px;min-height:34px;padding:0 8px;border-radius:9px;color:var(--text);font-size:var(--set-fs);line-height:1}
.set-root .set-nav button:hover{background:color-mix(in srgb,var(--text) 5%,transparent)}
.set-root .set-nav button[aria-current="true"]{background:color-mix(in srgb,var(--text) 10%,transparent)}
.set-nav .set-ic{flex:none;opacity:.85;stroke-width:1.6}
.set-root .set-crumb{display:flex;align-items:center;gap:6px;position:absolute;top:14px;left:0;right:0;height:28px;margin:0 28px;padding:0 16.5px;font-size:var(--set-fs);font-weight:500;color:var(--set-2nd);pointer-events:none}
.set-crumb i{font-style:normal}.set-crumb b{font-weight:500}
.set-main{padding:44.25px 28px 28px}
.set-title{display:none}
.set-sec.set-off{display:none}
.set-h{margin:0 0 18px;font-size:var(--set-fs-h1);line-height:28px;letter-spacing:0}
}
@media(min-width:761px) and (pointer:fine){.set-root button:focus-visible{outline:0;background:color-mix(in srgb,var(--text) 8%,transparent)}.set-root .set-tog:focus-visible{background:var(--set-off);outline:2px solid color-mix(in srgb,var(--set-on) 60%,transparent)}.set-root .set-tog[aria-checked="true"]:focus-visible{background:var(--set-on)}}
`;
