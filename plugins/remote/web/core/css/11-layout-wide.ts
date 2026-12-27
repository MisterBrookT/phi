// Phone page CSS, verbatim, in page order (split, brook 11-10).
export default String.raw`.login{position:fixed;inset:0;display:grid;place-items:center;padding:max(24px,var(--safe-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));background:var(--bg);color:var(--text);font-family:var(--font-ui);font-size:var(--size);z-index:9}.login>div{width:min(340px,100%);display:flex;flex-direction:column;align-items:stretch;gap:12px;text-align:center}.login-icon{width:64px;height:64px;margin:0 auto 12px;border-radius:14px}.login p{margin:0;color:var(--muted)}.login code{font-family:var(--font-mono);color:var(--text)}.login input{width:100%;min-height:44px;padding:0 14px;border-radius:10px;border:1px solid color-mix(in srgb,var(--text) 15%,transparent);background:var(--bg);color:var(--text);font:inherit}.login button{width:100%;min-height:44px;border-radius:10px;background:var(--text);color:var(--bg);font-family:var(--font-ui);font-size:var(--size);font-weight:600}
@media(max-width:760px){.list{position:fixed;left:0;top:0;transform:translateX(-102%)}.open .list{transform:none;box-shadow:20px 0 40px color-mix(in srgb,var(--palette-shadow) 12%,transparent)}.open .shade{opacity:1;pointer-events:auto}}
@media(min-width:761px){#menu{visibility:hidden}
/* iPad / wide: both side panels are docked, resizable by dragging their edge, and toggled with ⌘B (sessions) and ⌘E (files). */
.list{width:var(--side-w,var(--otty-side-w));flex:none;position:relative;background:var(--sidebar-background);border-right:var(--sidebar-border)}
/* Slides out to the left like the files panel; the chat grows with it. */.list{transition:margin-left .22s cubic-bezier(.2,.8,.2,1),visibility 0s}body.side-hidden .list{margin-left:calc(-1 * var(--side-w,var(--otty-side-w)));visibility:hidden;transition:margin-left .22s cubic-bezier(.2,.8,.2,1),visibility 0s .22s}body.side-hidden #menu{visibility:visible}
.files-panel{width:var(--files-w,340px)}
body.files-open .shade{opacity:0;pointer-events:none}
.files-panel{box-shadow:none!important}
.grip{position:absolute;top:0;bottom:0;width:14px;cursor:col-resize;z-index:4;touch-action:none}
.list .grip{right:0}/* The inspector scrolls, so its left-edge grip is fixed to the viewport at the inspector's edge. */.insp-grip{position:fixed;right:calc(var(--insp-w,var(--otty-insp-w)) - 7px);height:100%}@media(max-width:999px){.insp-grip{display:none}}.files-grip{display:none}
.grip:hover,.grip.drag{background:linear-gradient(to right,transparent 4px,var(--line) 4px,var(--line) 6px,transparent 6px)}
}
@media(max-width:760px){.grip{display:none}}.dragging .list,.dragging .shade{transition:none!important}
/* brook 12-27: one wide look for the Mac app, the iPad and a browser, in Otty's measured values (docs/mac-app.md "Wide look"; the
   --otty-* variables come from the theme's [mac-app], 00-theme.ts). html:root: these rules win over the panels' own, later files.
   The page is painted (--wide-background, 00-theme.ts); the side panels are the theme's tint over it and the chat is a card. */
@media(min-width:761px){.list h2,.list h3,.list [role=heading]{font-size:var(--size-header);font-weight:600;color:var(--muted)}
html:root .app{background:var(--wide-background)}html:root .list{background:var(--mac-side-tint)}
html:root .card{background:var(--bg);border-radius:var(--mac-card-radius);box-shadow:var(--mac-card-shadow);margin:var(--mac-card-margin);margin-left:0}html:root body.side-hidden .card{margin-left:var(--mac-card-margin)}
/* In a split the half with the focus is the card and the other half is see-through. Its content starts as far down, so no text moves with the focus. */html:root .ws-other-pane>.ws-tabs{margin-bottom:var(--mac-card-margin)}
html:root .list{font-size:var(--otty-font)}
html:root .inspector{font-size:var(--otty-font);line-height:var(--otty-line)}
/* Under 1000 px the inspector lies over the chat, so there it stays opaque. */@media(min-width:1000px){html:root .inspector{background:var(--mac-side-tint)}}
/* brook 12-27 ("the height alignment of sidebar, main page, and inspector"): one top line. Its height is --top-h, here and nowhere
   else: the sidebar's head, the title or the tabs, and the inspector's head are each that high with everything centred in it, and what
   is under them starts at one height too (the card's margin). 32: the centre is at 16, where Otty and the Mac app have their lights. */
:root{--top-h:32px}html:root .list{padding-top:var(--safe-top)}
html:root :is(.title-tabs,.ws-tabs){min-height:0;height:calc(var(--safe-top) + var(--top-h));padding-top:var(--safe-top)}
html:root #titleTabs{padding:var(--safe-top) 12px 0}html:root .title-tab{padding-top:0;padding-bottom:0;color:var(--titlebar-foreground);font-weight:500}
html:root .list-head{flex:none;min-height:0;height:var(--top-h);margin-bottom:var(--mac-card-margin);padding:0 0 0 5px;justify-content:flex-start}html:root .list-head .ic{width:15px;height:15px;stroke-width:1.7}
html:root #sessions .row{min-height:0;height:var(--otty-row-h);padding:var(--otty-row-pad);gap:6px}html:root #sessions .row b{font-size:var(--otty-font);line-height:var(--otty-line);font-weight:400}
/* A row is its name; the open one also has its menu button (holding any row opens the same menu). */
html:root #sessions .row small,html:root #sessions .row-wrap:not(.on) .row-more{display:none}html:root #sessions .row-more{height:var(--otty-row-h)}
html:root #sessions .row-group{font-size:var(--otty-header);font-weight:600;color:var(--muted);padding:6px 10px 2px}
html:root .inspector *{font-size:var(--otty-font)!important}html:root .inspector h2{font-size:var(--otty-header)!important;color:var(--muted)}
html:root .insp-path{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:normal}html:root .insp-row{min-height:var(--otty-act-h);padding:0 8px;align-content:center}
/* Only the Mac app: the window shows the blurred desktop (glass() in apps/phi-mac), so the page is see-through; the window's buttons
   float over the sidebar's top, so its own start after them; the sidebar has Otty's fixed width and no menu button. The split's gap
   beside the Info panel (280 against 188) is the look brook has; it changes with his yes. */
html.is-mac-app{background:transparent!important}html.is-mac-app body,html.is-mac-app .app{background:transparent}
html:root.is-mac-app .list-head{padding-left:72px}html.is-mac-app #sessions .row-more{display:none!important}
html.is-mac-app .list{width:var(--otty-side-w)}html.is-mac-app body.ws-split.insp-open:not(.ws-split-b) .ws-other-pane{margin-right:var(--insp-w,280px)}html.is-mac-app body.side-hidden .list{margin-left:calc(-1 * var(--otty-side-w))}}
/* brook 12-27 ("When I put my mouse on it, it shows, or not"): with a mouse these are hidden until it is over the sidebar, the top line's
   middle or the inspector, whichever has them, or the keyboard is there. They keep their room, so nothing moves. Touch has no hover: there they always show. */
@media(min-width:761px) and (hover:hover) and (pointer:fine){:is(.list-head .head-btn,.ws-plus,.ws-x,.insp-plus){opacity:0;transition:opacity .1s}
:is(.list:is(:hover,:has(.list-head :focus-visible)) .head-btn,.title-tabs:hover~.ws-plus,.ws-tabs:is(:hover,:has(:focus-visible)) .ws-plus,.ws-plus:is(:hover,:focus-visible,[aria-expanded="true"]),.ws-tab:is(:hover,:focus-visible) .ws-x,.inspector:is(:hover,:has(.insp-head :focus-visible)) .insp-plus,.insp-plus[aria-expanded="true"]){opacity:1}
/* the open row's menu, in a browser */html:root #sessions .row-wrap:not(:hover,:has(:focus-visible)) .row-more{opacity:0}}
/* A finger gets 44 px on each target. The drawn thing keeps its size: its tap area (::before) grows, and rows stand further apart. */
@media(min-width:761px) and (pointer:coarse){:root{--top-h:var(--touch)}
html:root #sessions .row-wrap{position:relative;margin-top:0;margin-bottom:8px}html:root #sessions .row-group{display:flex;align-items:center;min-height:var(--touch);margin-bottom:var(--space);padding:0 10px}
:is(.row,.row-more,.insp-pick,.insp-plus,.attach,.rich .copy-btn)::before{content:"";position:absolute}
html:root :is(.row,.row-more,.insp-pick,.insp-plus,.attach){position:relative}
:is(.row,.row-more)::before{inset:-4px 0}.insp-pick::before{inset:-8px 0}.insp-plus::before{inset:-8px}.attach::before{inset:-5px}
/* Down and to the left: the code block cuts off what is above it. */.rich .copy-btn::before{inset:-4px -4px -18px -8px}
html:root :is(.insp-row,.insp-tabs button,.insp-add button,.file-action,.crumbs button){min-height:var(--touch)}html:root .insp-tabs .insp-x{width:var(--touch)}}
`;
