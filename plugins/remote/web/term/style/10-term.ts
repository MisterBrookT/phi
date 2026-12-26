// Terminal page CSS, Otty's look (brook 12-12, step 3: "Otty's Glass Dark look exactly, and the light theme (Floating Card)
// too"). One set of variables per theme below, sourced from glass-dark.ottytheme / floating-card.ottytheme
// (refer/otty/design.md) and measured on ~/.phi/shots/otty-1747.png: one glass tint across the window (Otty's blur has no
// desktop behind it on the web, so the tint is the measured colour), the side panels a veil over it, sidebar 187 px,
// details 188 px, 13 px UI text, rows 36 px high and 38 px apart, title bar 32 px. The theme follows the device's light or
// dark mode (data-theme, set by 01-core from prefers-color-scheme). The rules after the blocks read only these variables.
// brook 12-20 (/v2/ readiness, item 3: "the terminal on a card floating over a glass background"): Glass Dark draws the
// terminal in a rounded card with a shadow over a glass backdrop (the browser has no desktop to blur; the Mac app keeps the
// real vibrancy), so chat and web panes inside the card are flush.
// Step 3 of the page plan (brook 12-12): the same look on every tab kind and overlay. Glass Dark has no container card, so a
// chat or web page (its own opaque page) sits in a rounded glass pane; menus, the settings sheet and the toast are frosted
// panels; file previews and scrollbars take the theme's colours. Floating Card already draws the card, so its panes are flush.
export default String.raw`html:root[data-theme]{color-scheme:dark;
  --side-w:187px;--details-w:188px;--title-h:33px;--container-pad:8px;--details-pad:0 20px 8px 17px;--act-h:28px;--kv-h:16.5px;--proc-h:22px;--font-term:Monaco,"JetBrains Mono",Menlo,monospace;--ui-font:13px;--ui-font-sm:12px;--ui-header:12px;--row-h:36px;--row-gap:2px;--header-h:21px;
  --font-ui:-apple-system,BlinkMacSystemFont,"SF Pro",sans-serif;
  --window-surface:#2e3721;--glass-veil:rgba(37,40,50,0.365);--sidebar-background:var(--glass-veil);--details-background:var(--glass-veil);
  --sidebar-border:none;--details-border:none;--bg:rgba(26,31,19,0.55);--card-margin:4px 8px 8px 8px;--card-radius:12px;--card-shadow:0 8px 28px rgba(0,0,0,0.35),0 1px 3px rgba(0,0,0,0.25);--card-border:1px solid rgba(255,255,255,0.10);
  --glass-backdrop:radial-gradient(120% 90% at 15% 10%,#4a5a32 0%,transparent 60%),radial-gradient(90% 80% at 90% 95%,#22301a 0%,transparent 65%),linear-gradient(160deg,#3a4628,#262e1a);
  --text:#F7F8FF;--muted:#C9CEDB;--faint:#8E95A8;--accent:#b4d979;--on-accent:#252A35;--line:rgba(247,248,255,0.10);
  --titlebar-foreground:#DCE0EA;--panel-surface:#40434b;--panel-border:#6B7286;--token-shadow:0 22px 60px rgba(0,0,0,0.34);
  --tab-radius:8px;--tab-foreground:#C9CEDB;--tab-font-weight:400;--tab-hover-background:rgba(255,255,255,0.10);
  --tab-active-background:rgba(255,255,255,0.16);--tab-active-foreground:#FFFFFF;--tab-active-border:1px solid rgba(255,255,255,0.18);--tab-active-shadow:none;--tab-active-font-weight:500;
  --badge-error:#FF8A8A;--spin-track:rgba(201,206,219,0.30);--spin-head:#C9CEDB;
  --glass-panel:rgba(52,57,68,0.78);--glass-blur:saturate(160%) blur(24px);--glass-edge:1px solid rgba(255,255,255,0.12);--field-background:rgba(255,255,255,0.08);
  --pane-inset:0;--pane-radius:0;--pane-border:0 solid transparent;--pane-shadow:none;--web-sep:0 solid transparent;--scroll-thumb:rgba(255,255,255,0.18)}
html:root[data-theme$="light"],html:root[data-theme="floating-card"]{color-scheme:light;
  --window-surface:#ECECEE;--glass-backdrop:none;--glass-veil:transparent;--bg:#FFFFFF;--card-margin:4px 16px 16px 0;--card-radius:15px;--card-shadow:0 1.5px 6px rgba(0,0,0,0.18);--card-border:1px solid #e5e5e5;
  --text:#18181B;--muted:#52525B;--faint:#A1A1AA;--accent:#000000;--on-accent:#FFFFFF;--line:#E5E5E5;
  --titlebar-foreground:#52525B;--panel-surface:#FAFAFA;--panel-border:#E5E5E5;--token-shadow:0 10px 30px rgba(0,0,0,0.12);
  --tab-radius:6px;--tab-foreground:#52525B;--tab-font-weight:400;--tab-hover-background:rgba(0,0,0,0.04);
  --tab-active-background:rgba(255,255,255,0.9);--tab-active-foreground:#18181B;--tab-active-border:1px solid #e5e5e5;--tab-active-shadow:0 1px 2px rgba(0,0,0,0.05);--tab-active-font-weight:700;
  --badge-error:#D73A49;--spin-track:rgba(82,82,91,0.25);--spin-head:#52525B;
  --glass-panel:rgba(255,255,255,0.82);--glass-edge:1px solid rgba(0,0,0,0.08);--field-background:rgba(0,0,0,0.04);
  --pane-inset:0;--pane-radius:0;--pane-border:0 solid transparent;--pane-shadow:none;--web-sep:1px solid var(--line);--scroll-thumb:rgba(0,0,0,0.20)}
[hidden]{display:none!important}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;height:100%;overflow:hidden;overscroll-behavior:none;background:var(--glass-backdrop,none),var(--window-surface);color:var(--text);font-family:var(--font-ui);font-size:var(--ui-font);line-height:1.3}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
.ic{flex:none;display:block}
/* brook 12-13: the tab's name sits centred in the window's top bar, like Otty (otty-title-center.png); no second title row.
   The title bar is the middle column's top strip; the sidebar and details panel run to the window top and own their strip
   (the traffic lights and the group / + buttons on the left, the details tabs on the right), as in Otty. */
#app{display:grid;height:100dvh;grid-template-columns:var(--side-w) 0 1fr 0 var(--details-w);grid-template-rows:var(--title-h) 1fr auto;
  grid-template-areas:"side sedge title dedge details" "side sedge terms dedge details" "side sedge bar dedge details"}
body.hide-side #app{grid-template-columns:0 0 1fr 0 var(--details-w)}body.hide-details #app{grid-template-columns:var(--side-w) 0 1fr 0 0}
body.hide-side.hide-details #app{grid-template-columns:0 0 1fr 0 0}body.hide-side #side,body.hide-details #details{visibility:hidden}
#titlebar{grid-area:title;position:relative;z-index:4;display:flex;align-items:center;gap:2px;padding:0 8px;color:var(--titlebar-foreground);-webkit-app-region:drag;user-select:none}
#titlebar button{-webkit-app-region:no-drag}
#wtitle{position:absolute;left:50%;top:0;height:var(--title-h);line-height:var(--title-h);transform:translateX(-50%);max-width:60%;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
.title-gap{flex:1}
.icon-btn{color:var(--faint);width:26px;height:24px;border-radius:6px;display:grid;place-items:center}
.icon-btn:hover{background:var(--tab-hover-background);color:var(--text)}
/* Otty shows the window's buttons only while the pointer is over the top bar. */
@media (hover:hover) and (min-width:701px){#titlebar .icon-btn,.side-top .icon-btn{opacity:0;transition:opacity .15s}#titlebar:hover .icon-btn,.side-top:hover .icon-btn,.icon-btn:focus-visible{opacity:1}}
#empty{position:absolute;inset:0;display:grid;place-items:center}
#terms{grid-area:terms;position:relative;background:var(--bg);min-height:0;min-width:0;margin:var(--card-margin);border-radius:var(--card-radius);box-shadow:var(--card-shadow);border:var(--card-border);overflow:hidden}
/* Otty's [container] padding 8 around the terminal grid; the grid's own background is "none" (the window shows through). */
.term{position:absolute;inset:0 var(--container-pad) var(--container-pad);visibility:hidden}.term.on{visibility:visible}
/* ghostty-web makes the pane contenteditable for typing; WebKit (Phi.app, iPad) then draws its own caret down the pane's left
   edge, a full-height white line. The terminal draws its own cursor. */
.term{caret-color:transparent;outline:none}
.term.kind-chat{inset:var(--pane-inset);border-radius:var(--pane-radius);border:var(--pane-border);box-shadow:var(--pane-shadow);overflow:hidden}.chat-frame{border:0;width:100%;height:100%;display:block;background:var(--bg)}
#settings{position:fixed;inset:0;z-index:25;background:var(--palette-scrim)}
.rows,.dbody,.web-box,.pv-box,.menu,#settings .sheet{scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
.edge{position:relative;z-index:3}.edge::after{content:"";position:absolute;inset:0 -3px;cursor:col-resize}
#side-edge{grid-area:sedge}#details-edge{grid-area:dedge}
#side{grid-area:side;grid-row:1 / 4;display:flex;flex-direction:column;min-width:0;padding:0 8px 8px;overflow:hidden;background:var(--sidebar-background);border-right:var(--sidebar-border)}
/* The sidebar's top strip: the window's traffic lights sit at its left (Mac app), the group and + buttons at its right. */
/* Spaces (brook 12-19, today's page's look): quiet pills that wrap; the open space is filled. */
#spaces{display:flex;flex-wrap:wrap;gap:4px;padding:2px 2px 8px;flex:none}#spaces:empty{display:none}#spaces .space,#spaces .space-add{border:0;background:transparent;font:inherit;font-size:var(--ui-header);color:var(--faint);padding:3px 10px;border-radius:999px;min-height:28px;cursor:pointer}
#spaces .space.on{color:var(--text);background:var(--tab-active-background);font-weight:600}#side .space-empty{color:var(--faint);font-size:var(--ui-header);padding:8px 10px}
.side-top{display:flex;justify-content:flex-end;gap:2px;height:var(--title-h);flex:none;align-items:center;padding-left:72px;-webkit-app-region:drag}.side-top button{-webkit-app-region:no-drag}
.rows{flex:1;overflow-y:auto;overflow-x:hidden;padding-top:4px}
/* Rows measured on otty-beautiful.png: 36 px rows 38 apart, text 18 px from the window edge, a plain name (no icon). */
.row{height:var(--row-h);margin-bottom:var(--row-gap);display:flex;align-items:center;gap:8px;padding:0 9px 0 calc(9px + var(--depth,0) * 14px);border-radius:var(--tab-radius);border:1px solid transparent;
  color:var(--tab-foreground);font-weight:var(--tab-font-weight);cursor:default;white-space:nowrap}
.row:hover{background:var(--tab-hover-background)}
.row.on{background:var(--tab-active-background);border:var(--tab-active-border);color:var(--tab-active-foreground);font-weight:var(--tab-active-font-weight);box-shadow:var(--tab-active-shadow)}
.row.outside{color:var(--faint)}.row.ghost{opacity:.35}
.row.drop-before{box-shadow:0 -2px 0 var(--accent)}.row.drop-after{box-shadow:0 2px 0 var(--accent)}
.row .title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.kind-ic{display:grid;place-items:center;flex:none;color:var(--faint)}.row.on .kind-ic{color:inherit}
.twisty,.chev{width:10px;display:grid;place-items:center;color:var(--faint);transform:rotate(90deg);transition:transform .12s;flex:none}
.row.child .twisty{margin-left:-14px}
/* brook 12-14: a meta session's head row (row.head) keeps its twisty in the left padding, so its sessions read as indented under it. */.row.head .twisty{margin-left:-9px}
.twisty.collapsed,.ghead.collapsed .chev{transform:none}
.badge{flex:none;width:7px;height:7px;border-radius:50%}.badge.dot{background:var(--accent)}.badge.err{background:var(--badge-error)}
.badge.spin{width:13px;height:13px;border:1.5px solid var(--spin-track);border-top-color:var(--spin-head);animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
/* Group headers (Otty: Brook, Mlinfra, Phi): 12 px semibold tertiary, 23 px high, text in line with the row names. */
.ghead{display:flex;align-items:center;gap:6px;height:var(--header-h);margin-bottom:var(--row-gap);padding:0 10px;color:var(--faint);font-size:var(--ui-header);font-weight:600;white-space:nowrap;overflow:hidden;cursor:default}
.ghead .chev{display:none;margin-left:-14px}.ghead:hover .chev,.ghead.collapsed .chev{display:grid}
/* brook 12-13 (shared sidebar model): data parts (role, run state, todo n/m) small and quiet; a group header under a dragged session shows where it lands. */
.row .part,.ghead .part{flex:0 1 auto;min-width:0;max-width:45%;font-size:var(--ui-header);font-weight:400;color:var(--faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.row .title{min-width:3.5em}.row:has(.part) .title{flex:0 1 auto}.row .part~.badge{margin-left:auto}.ghead .part{margin-left:auto}
#dbody .board-tree{font-size:var(--ui-font-sm)}/* the Board tab (core/css/07-board-tree.ts) in the details panel type */
.ghead.drop-in,.row.head.drop-in{color:var(--text);box-shadow:inset 0 0 0 1px var(--accent);border-radius:var(--tab-radius)}
.rename{flex:1;min-width:0;font:inherit;color:var(--text);background:var(--field-background);border:var(--tab-active-border);border-radius:5px;padding:2px 5px;outline:none}
/* Details panel, measured on otty-beautiful.png: its tab strip is the window's top strip; text 17 px in, values 20 px from the right. */
#details{grid-area:details;grid-row:1 / 4;display:flex;flex-direction:column;min-width:0;overflow:hidden;padding:var(--details-pad);color:var(--muted);background:var(--details-background);border-left:var(--details-border)}
.dtabs{display:flex;gap:2px;height:var(--title-h);align-items:center;overflow:hidden;flex:none;margin-left:-6px;padding-right:28px;-webkit-app-region:drag}.dtabs button{-webkit-app-region:no-drag}
.dtab{color:var(--faint);display:flex;align-items:center;gap:5px;padding:4px 6px;border-radius:6px;font-size:var(--ui-font-sm);font-weight:500;white-space:nowrap;min-width:0}
.dtab span{display:none}.dtab.on span{display:inline}
.dtab:hover{background:var(--tab-hover-background)}.dtab.on{color:var(--text)}
.dtab.more{margin-left:auto}
#details{container-type:inline-size}.dpick{display:none;align-items:center;gap:5px;flex:1;min-width:0;padding:4px 6px;border-radius:6px;color:var(--text);font-size:var(--ui-font-sm);font-weight:500}
.dpick span{flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dpick-chev{display:grid;color:var(--muted)}.dpick:hover{background:var(--tab-hover-background)}
@container (max-width:219px){.dpick{display:flex}.dtabs .dtab{display:none}}.dtab.drop-before{box-shadow:-2px 0 0 var(--accent)}.dtab.drop-after{box-shadow:2px 0 0 var(--accent)}
.dbody{flex:1;overflow:auto;min-height:0;padding-top:16px}.dbody section{margin:0 0 18px}
.dbody h4{margin:0;line-height:19.5px;font-size:var(--ui-header);font-weight:600;color:var(--muted)}
.cwd{font-family:var(--font-term);font-size:11.5px;line-height:19.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:4px}
.act{display:flex;align-items:center;gap:7px;width:calc(100% + 4px);margin-left:-2px;color:var(--accent);height:var(--act-h);padding:0 2px;border-radius:5px;font-size:var(--ui-font);font-weight:500;text-align:left}
.act:hover{background:var(--tab-hover-background)}
.kv{display:flex;justify-content:space-between;gap:6px;font-size:var(--ui-font-sm);line-height:var(--kv-h);white-space:nowrap}
.kv span:last-child{overflow:hidden;text-overflow:ellipsis;color:var(--muted)}
.proc{display:grid;grid-template-columns:8px auto 1fr auto;gap:8px;align-items:center;height:var(--proc-h);font-size:var(--ui-font-sm)}
.proc i{width:8px;height:8px;border-radius:50%;background:var(--accent)}
.proc b{font-weight:600;font-size:var(--ui-font);color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.proc span{color:var(--muted);font-size:var(--ui-font-sm)}.proc span:last-child{text-align:right}
.muted{color:var(--muted);font-size:var(--ui-font)}
.branch{display:flex;align-items:center;gap:6px;color:var(--text);font-size:var(--ui-font-sm)}
.gfile{display:flex;gap:6px;font-size:var(--ui-font-sm);padding:2px 0;white-space:nowrap;overflow:hidden}.gfile span:last-child{overflow:hidden;text-overflow:ellipsis}
.st{width:16px;flex:none;color:var(--accent);font-family:var(--font-mono)}.st-D{color:var(--palette-error)}
.tree{margin-top:6px}
.frow{display:flex;align-items:center;gap:5px;height:24px;font-size:var(--ui-font-sm);border-radius:5px;white-space:nowrap;overflow:hidden;cursor:default}
.frow:hover{background:var(--tab-hover-background)}.frow .chev{transform:none}.frow.open .chev{transform:rotate(90deg)}
.vterm{height:100%;min-height:200px;position:relative}
.addview{display:flex;flex-direction:column;gap:4px;margin:6px 0}
.addview input{font:inherit;background:var(--field-background);border:var(--tab-active-border);color:var(--text);border-radius:5px;padding:4px 6px}
.addview button{border-radius:5px;background:var(--tab-active-background);color:var(--tab-active-foreground);padding:4px}
.menu{position:fixed;z-index:20;min-width:180px;padding:5px;border-radius:10px;background:var(--glass-panel);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);border:var(--glass-edge);box-shadow:var(--token-shadow)}
.menu button{display:block;width:100%;text-align:left;color:var(--text);padding:5px 10px;border-radius:5px;cursor:default}
.menu button:hover{background:var(--accent);color:var(--on-accent)}
.menu-h{padding:4px 10px 2px;color:var(--faint);font-size:var(--ui-header);font-weight:600}
.menu hr{border:0;border-top:1px solid var(--line);margin:4px 6px}
#keybar{grid-area:bar;display:none;gap:6px;padding:6px 6px max(6px,env(safe-area-inset-bottom))}
#keybar button{flex:1;min-height:40px;border-radius:8px;background:var(--tab-hover-background);color:var(--text)}
#keybar button.on{background:var(--accent);color:var(--on-accent)}
#search{position:absolute;top:8px;right:16px;z-index:5}
#search input{width:240px;padding:6px 10px;border-radius:8px;border:var(--glass-edge);background:var(--glass-panel);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);color:var(--text);font:inherit;outline:none;box-shadow:var(--token-shadow)}
#scrim{display:none}
#note{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:30;padding:8px 14px;border-radius:10px;background:var(--glass-panel);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);border:var(--glass-edge);box-shadow:var(--token-shadow);color:var(--text)}
.login{position:fixed;inset:0;z-index:40;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text)}
.login>div{width:min(340px,100%);display:flex;flex-direction:column;align-items:stretch;gap:12px;text-align:center}
.login-icon{width:64px;height:64px;margin:0 auto 12px;border-radius:14px}.login p{margin:0;color:var(--muted)}.login code{font-family:var(--font-mono);color:var(--text)}
.login input{width:100%;min-height:44px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--text);font:inherit}
.login button{width:100%;min-height:44px;border-radius:10px;background:var(--text);color:var(--bg);font-weight:600}
/* Mac app (apps/phi-mac adds .is-mac-app; the window is transparent with macOS vibrancy, Otty's [window] material): the
   page shows the blurred desktop, as Otty does; the sidebar keeps its #2528325d veil, the details panel and the terminal none.
   The browser page keeps the solid measured tint (no desktop to blur). */
@media (min-width:701px){html.is-mac-app,html.is-mac-app body,html.is-mac-app #terms{background:transparent}}
/* brook 12-20: under 1000 px (iPhone, iPad portrait) the sidebar and details panel slide in over the terminal from the
   title-bar buttons with the scrim (panelOverlay() in 01-core); 1000 px and up they dock as columns. */
@media (max-width:999px){
  #app,body.hide-side #app,body.hide-details #app{grid-template-columns:1fr;grid-template-areas:"title" "terms" "bar"}
  body.hide-side #side,body.hide-details #details{visibility:visible}
  .edge{display:none}
  #side,#details{position:fixed;top:0;bottom:0;z-index:10;width:min(300px,82vw);background:linear-gradient(var(--glass-veil),var(--glass-veil)),var(--window-surface);box-shadow:var(--token-shadow);padding-top:env(safe-area-inset-top);transition:transform .18s}
  #side{left:0;transform:translateX(-100%)}#details{right:0;transform:translateX(100%)}
  body.show-side #side,body.show-details #details{transform:none}
  body.show-side #scrim,body.show-details #scrim{display:block;position:fixed;inset:0;z-index:9;background:var(--palette-scrim)}
  #titlebar .icon-btn{opacity:1}}
/* iPhone: terminal only, plus a key bar. */
@media (max-width:700px){
  #app,body.hide-side #app,body.hide-details #app{grid-template-rows:40px 1fr auto;padding-top:env(safe-area-inset-top)}
  #titlebar{padding:0 6px}#wtitle{line-height:40px;height:40px}#keybar{display:flex}.term{inset:0 4px 4px}.term.kind-chat{inset:0;border-radius:0;border:0;box-shadow:none}
  .side-top{padding-left:0;height:40px}.dtabs{height:40px}
  #terms{margin:0 6px;border-radius:var(--card-radius)}
  .row{height:40px}}
`;
