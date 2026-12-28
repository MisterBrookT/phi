// Settings (features/settings/js/20-settings.ts draws it). Otty's own settings window, measured headless from
// ~/.phi/otty-ref/otty-settings.html (otty-settings-values.md): 212 px section column (padding 48 10 10, 28 px search pill,
// 34 px nav buttons, radius 9, gap 10, 20 px icons), content padding 44.25 28 28, breadcrumb at top 14, 22/28 section title,
// 12 px cards with 44 px rows (padding 10 16, gap 16), 12/15 labels, 11/15 descriptions, 1 px hairlines inset 16, 28 px
// select pills with chevrons-up-down, 38x22 toggles. Colours come from the theme's variables (text mixed into the surface),
// Otty's numbers where phi has none. The dialog box is the page's own (#sheet on the old page, #settings>.sheet on the new).
export default String.raw`:root{--acct-h:36px;--set-fs:var(--otty-font);--set-fs-h1:calc(var(--otty-font)*22/13);--set-fs-lbl:calc(var(--otty-font)*12/13);--set-fs-desc:calc(var(--otty-font)*11/13);--set-bg:var(--bg);--set-side:var(--window-surface);--set-card:color-mix(in srgb,var(--text) 4.5%,var(--set-bg));--set-sep:color-mix(in srgb,var(--text) 7.5%,transparent);--set-ctl:color-mix(in srgb,var(--text) 10%,transparent);--set-ctl-hover:color-mix(in srgb,var(--text) 15%,transparent);--set-2nd:color-mix(in srgb,var(--text) 55%,var(--set-bg));--set-on:var(--palette-live);--set-off:color-mix(in srgb,var(--text) 17%,transparent)}
/* Accounts (js/26-accounts.ts), the same in Settings and in the panel: a line is a sidebar row (36 px, 44 for a finger). */
.acct{font-family:var(--font-ui);font-size:var(--size-row);line-height:1.35;color:var(--text);text-align:left}
@media(max-width:760px),(pointer:coarse){:root{--acct-h:44px}}
.acct :is(p,h3,ul){margin:0;padding:0}.acct ul{list-style:none}
.acct .acct-provider{display:flex;align-items:center;gap:7px;padding:12px 14px 3px;font-size:var(--size-sm);line-height:1.35;font-weight:600;color:var(--muted)}
.acct .acct-row{display:flex;align-items:center;min-height:var(--acct-h);margin:0 6px;border-radius:var(--tab-radius)}.acct .acct-row:has([aria-expanded="true"]){background:var(--hover-open)}@media(hover:hover){.acct .acct-row:hover{background:var(--hover-fill)}}.acct .acct-row:has(.acct-line:active){background:var(--hover-fill)}
.acct button{width:auto;margin:0;border:0;background:none;color:inherit;font:inherit;box-shadow:none;cursor:pointer}
.acct .acct-line{flex:1;min-width:0;display:flex;align-items:center;gap:12px;min-height:var(--acct-h);padding:0 8px;text-align:left;border-radius:inherit}
.acct .acct-line b{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
.acct .acct-here{flex:none;font-size:var(--size-sm);color:var(--faint)}
.acct .acct-state{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;font-size:var(--size-sm);color:var(--muted)}.acct .acct-amber{color:var(--palette-warn)}
.acct .acct-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;min-height:calc(var(--acct-h) - 8px);padding:0 12px;border-radius:var(--tab-radius);background:var(--set-ctl);color:var(--text);font-size:var(--size-sm);font-weight:500;text-decoration:none;white-space:nowrap}
.acct .acct-row .acct-btn{margin-right:4px}/* A finger gets 44 px where the drawn button is 36. */@media(max-width:760px),(pointer:coarse){.acct .acct-btn{position:relative}.acct :is(.acct-row,.acct-ask,.acct-coderow) .acct-btn::after{content:"";position:absolute;inset:-4px 0}}.acct .acct-go{background:var(--accent);color:var(--bg)}.acct .acct-danger,.acct .acct-err{color:var(--palette-error)}.acct .acct-btn:disabled{opacity:.5}
.acct .acct-quiet{display:inline-flex;align-items:center;min-height:var(--acct-h);padding:0;color:var(--muted);font-size:var(--size-sm);text-decoration:none;text-align:left}@media(hover:hover){.acct .acct-quiet:hover{color:var(--text)}}
.acct :is(button,a,input):focus-visible{outline:2px solid color-mix(in srgb,var(--set-on) 60%,transparent);outline-offset:1px}
.acct .acct-more{padding:4px 14px 8px;font-size:var(--size-sm);color:var(--muted)}.acct .acct-more>p{display:flex;justify-content:space-between;gap:16px;padding:3px 0}.acct .acct-more>p>:last-child{color:var(--text);text-align:right;overflow-wrap:anywhere}
.acct .acct-ask{display:flex;flex-wrap:wrap;gap:8px;padding:8px 0 2px}.acct .acct-ask p{flex-basis:100%;color:var(--text)}
.acct .acct-form{padding:0 14px 8px}.acct .acct-head{display:flex;align-items:center;gap:6px;min-height:44px;margin-left:-8px;padding-right:32px}.acct .acct-head b{flex:none;font-weight:600}.acct .acct-head span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}
.acct .acct-back{display:grid;place-items:center;width:28px;flex:none;min-height:var(--acct-h);padding:0;color:var(--muted)}.acct .acct-back svg{transform:scaleX(-1)}
.acct .acct-step{display:flex;flex-direction:column;align-items:stretch;gap:10px;padding:4px 0 8px}.acct .acct-step .acct-btn{min-height:var(--acct-h);font-size:var(--size-row)}.acct .acct-form .acct-err,.acct .acct-note{overflow-wrap:anywhere}
.acct .acct-warn{padding:8px 14px 0;overflow-wrap:anywhere}
.acct .acct-note{color:var(--muted)}.acct .acct-note b{font-weight:500;color:var(--text)}.acct .acct-note .spin{margin-right:8px}
.acct .acct-coderow{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 6px 6px 14px;border-radius:var(--tab-radius);background:var(--set-ctl)}.acct .acct-code{font-family:var(--font-mono);font-size:1.25em;letter-spacing:.08em;user-select:all;-webkit-user-select:all}.acct .acct-coderow .acct-btn{min-height:calc(var(--acct-h) - 8px)}
.acct .acct-ok{display:flex;align-items:center;gap:8px;color:var(--palette-ok)}.acct .acct-ok b{font-weight:600}
.acct .acct-paste{display:flex;flex-direction:column;gap:8px;margin:0}.acct .acct-paste label{color:var(--muted)}.acct .acct-paste input{width:100%;height:var(--acct-h);padding:0 10px;border:1px solid var(--line);border-radius:var(--tab-radius);background:var(--field);color:var(--text);font:inherit;font-family:var(--font-mono)}
.acct .acct-foot{display:flex;justify-content:space-between;gap:16px;border-top:1px solid var(--line);padding-top:6px}.acct .acct-help{display:flex;flex-direction:column;align-items:flex-start;padding-bottom:6px}
.acct .acct-add{display:flex;align-items:center;gap:7px;min-height:var(--acct-h);margin:8px 6px 0;padding:0 8px;color:var(--muted);font-size:var(--size-sm)}@media(hover:hover){.acct .acct-add:hover{color:var(--text)}}
.acct .acct-pick{display:flex;gap:8px}.acct .acct-pick .acct-btn{flex:1}.acct .acct-pick [aria-pressed="true"]{box-shadow:inset 0 0 0 1.5px var(--accent)}.acct #acctName{font-family:inherit}.acct .acct-more .acct-btn{margin:6px 12px 2px 0}
/* The popover's accounts: the name and what is left, then a thin bar and when it is full again. */
.acct .acct-b{padding:7px 12px}.acct .acct-b>p{display:flex;align-items:center;gap:6px;min-height:18px}.acct .acct-b>p+p{min-height:16px;gap:10px;font-size:var(--size-sm);color:var(--muted)}
.acct .acct-b b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}.acct .acct-mine{display:flex;flex:none;color:var(--muted)}.acct .acct-pct{margin-left:auto;padding-left:12px;font-variant-numeric:tabular-nums}
.acct .acct-bar{flex:1;height:3px;border-radius:2px;background:var(--set-ctl);overflow:hidden}.acct .acct-bar i{display:block;height:100%;border-radius:2px;background:color-mix(in srgb,var(--text) 55%,transparent)}.acct .acct-at{flex:none;min-width:8em;margin-left:auto;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.acct .acct-b .acct-btn{margin-left:auto}.acct .acct-b .acct-quiet{min-height:24px;color:var(--palette-warn)}.acct-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(max-width:760px),(pointer:coarse){.acct .acct-b .acct-btn::after{content:"";position:absolute;inset:-4px 0}.acct .acct-b .acct-quiet{min-height:44px}}
/* The accounts line at the bottom of the sidebar: a button per provider. */
#acctLine{display:flex;align-items:center;flex:none;width:100%;min-height:var(--acct-h);margin-top:4px;padding:0 3px;border-top:1px solid var(--line);color:var(--muted);font-family:var(--font-ui);font-size:var(--size-sm);line-height:1.35;white-space:nowrap;overflow:hidden}#acctLine[hidden]{display:none}
#acctLine .acct-p{display:flex;align-items:center;gap:5px;flex:none;min-height:calc(var(--acct-h) - 8px);padding:0 7px;border:0;border-radius:var(--hover-radius);background:none;color:inherit;font:inherit;cursor:pointer;transition:background var(--hover-time)}@media(hover:hover){#acctLine .acct-p:hover{background:var(--hover-fill);color:var(--text)}}#acctLine .acct-p[aria-expanded="true"]{background:var(--hover-open);color:var(--text)}#acctLine .acct-p:is(:focus-visible,:active){background:var(--hover-fill);color:var(--text);outline:0}
@media(max-width:760px),(pointer:coarse){#acctLine .acct-p{min-width:44px;min-height:var(--acct-h)}}
#acctLine svg{flex:none}#acctLine .acct-p.acct-amber{color:var(--palette-warn)}#acctLine .acct-s,#acctLine:not([data-fit="full"]) .acct-n,#acctLine[data-fit^="short"] .acct-f{display:none}#acctLine .acct-l{position:relative;display:flex;flex:none}#acctLine .acct-dot{position:absolute;top:-3px;right:-3px;width:6px;height:6px;border-radius:50%;background:var(--palette-warn);box-shadow:0 0 0 1.5px var(--sidebar-background)}#acctLine[data-fit^="short"] .acct-p{gap:4px;padding:0 5px}#acctLine[data-fit$="tight"]{padding:0;font-size:calc(var(--size-sm)*12/13)}#acctLine[data-fit$="tight"] .acct-p{gap:3px;padding:0 3px}#acctLine[data-fit$="tight"] svg{width:12px;height:12px}#acctLine[data-fit^="short"] .acct-s{display:inline}
/* The list above it fades out before the line; scrolled to the end, the room under the last row fades, not the row. */
.list-scroll:has(~#acctLine:not([hidden])){padding-bottom:24px;scroll-padding-bottom:24px;-webkit-mask-image:linear-gradient(to top,transparent,black 24px);mask-image:linear-gradient(to top,transparent,black 24px)}
.set-root #accountsRows .acct{padding-bottom:8px}
#accountsPanel{position:fixed;left:var(--acct-x,12px);bottom:calc(env(safe-area-inset-bottom) + var(--acct-h) + 14px);z-index:25;width:250px;max-height:min(560px,calc(100dvh - var(--acct-h) - 40px));overflow:auto;overscroll-behavior:contain;padding:5px 0;border-radius:10px;background:var(--panel);color:var(--text);box-shadow:0 0 0 .5px var(--line),0 12px 40px color-mix(in srgb,var(--palette-shadow) 28%,transparent);outline:0}#accountsPanel:has(.acct-head){width:min(320px,calc(100vw - 24px))}
#accountsPanel[hidden],.acct-shade[hidden]{display:none}.acct-shade{position:fixed;inset:0;z-index:24}
/* The list closes on a tap outside or Escape; a screen reader still finds the button, and a sign-in shows it. */#accountsPanel>.acct-close{position:absolute;z-index:1;top:0;right:4px;display:grid;place-items:center;width:44px;height:44px;border:0;background:none;color:var(--muted)}#accountsPanel:not(:has(.acct-head))>.acct-close:not(:focus-visible){width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(max-width:760px){#accountsPanel,#accountsPanel:has(.acct-head){left:0;right:0;bottom:var(--keyboard-offset,0px);width:auto;max-height:calc(100dvh - var(--safe-top) - 40px - var(--keyboard-offset,0px));padding:8px 6px calc(env(safe-area-inset-bottom) + 10px);border-radius:16px 16px 0 0}.acct-shade{background:color-mix(in srgb,var(--palette-shadow) 18%,transparent)}}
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
.set-root .set-row,.set-root .setting-row{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:44px;padding:10px 16px;border:0;border-radius:0;background:none;color:var(--text);font-size:var(--set-fs-lbl);line-height:15px;text-align:left}
/* Background shows only where one is painted: a wide page outside the Mac app, in a see-through theme (--wide-choice, 00-theme.ts). */
.set-bg{display:none}@media(min-width:761px){:where(html:not(.is-mac-app)) .set-bg{display:var(--wide-choice)}}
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
/* The toggle: 38x22 track, 18 px knob 2 px in, macOS blue when on. A wider invisible hit area for touch. */
.set-root .set-tog{position:relative;flex:none;width:38px;height:22px;min-height:22px;border-radius:20px;background:var(--set-off);transition:background .2s cubic-bezier(.4,0,.2,1);cursor:pointer}
.set-root .set-tog[disabled]{opacity:.5;cursor:default}#gatewayRows{margin-top:16px}#gatewayRows[hidden]{display:none}#gatewayRows code{font-family:var(--font-mono);overflow-wrap:anywhere}
.set-root .set-tog::before{content:"";position:absolute;inset:-11px -6px}
.set-root .set-tog::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:var(--palette-white);box-shadow:0 1px 2px color-mix(in srgb,var(--palette-shadow) 20%,transparent);transition:transform .2s cubic-bezier(.4,0,.2,1)}
.set-root .set-tog[aria-checked="true"]{background:var(--set-on)}.set-root .set-tog[aria-checked="true"]::after{transform:translateX(16px)}
.set-root .set-tog:focus-visible{outline:2px solid color-mix(in srgb,var(--set-on) 60%,transparent);outline-offset:2px}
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
