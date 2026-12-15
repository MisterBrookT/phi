// Phone page CSS, verbatim, in page order (split, brook 11-10).
export default String.raw`.login{position:fixed;inset:0;display:grid;place-items:center;padding:max(24px,var(--safe-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));background:var(--bg);color:var(--text);font-family:var(--font-ui);font-size:var(--size);z-index:9}.login>div{width:min(340px,100%);display:flex;flex-direction:column;align-items:stretch;gap:12px;text-align:center}.login-icon{width:64px;height:64px;margin:0 auto 12px;border-radius:14px}.login p{margin:0;color:var(--muted)}.login code{font-family:var(--font-mono);color:var(--text)}.login input{width:100%;min-height:44px;padding:0 14px;border-radius:10px;border:1px solid color-mix(in srgb,var(--text) 15%,transparent);background:var(--bg);color:var(--text);font:inherit}.login button{width:100%;min-height:44px;border-radius:10px;background:var(--text);color:var(--bg);font-family:var(--font-ui);font-size:var(--size);font-weight:600}
@media(max-width:760px){.list{position:fixed;left:0;top:0;transform:translateX(-102%)}.open .list{transform:none;box-shadow:20px 0 40px color-mix(in srgb,var(--palette-shadow) 12%,transparent)}.open .shade{opacity:1;pointer-events:auto}}
@media(min-width:761px){#menu{visibility:hidden}
/* iPad / wide: both side panels are docked, resizable by dragging their edge, and toggled with ⌘B (sessions) and ⌘E (files). */
.list{width:var(--side-w,240px);flex:none;position:relative;background:var(--sidebar-background);border-right:var(--sidebar-border)}
/* Slides out to the left like the files panel; the chat grows with it. */.list{transition:margin-left .22s cubic-bezier(.2,.8,.2,1),visibility 0s}body.side-hidden .list{margin-left:calc(-1 * var(--side-w,240px));visibility:hidden;transition:margin-left .22s cubic-bezier(.2,.8,.2,1),visibility 0s .22s}body.side-hidden #menu{visibility:visible}
.files-panel{width:var(--files-w,340px)}
body.files-open .shade{opacity:0;pointer-events:none}
.files-panel{box-shadow:none!important}
.grip{position:absolute;top:0;bottom:0;width:14px;cursor:col-resize;z-index:4;touch-action:none}
.list .grip{right:0}/* The inspector scrolls, so its left-edge grip is fixed to the viewport at the inspector's edge. */.insp-grip{position:fixed;right:calc(var(--insp-w,280px) - 7px);height:100%}.files-grip{display:none}
.grip:hover,.grip.drag{background:linear-gradient(to right,transparent 4px,var(--line) 4px,var(--line) 6px,transparent 6px)}
}
@media(max-width:760px){.grip{display:none}}@media(prefers-reduced-motion:reduce){.list,.shade,.activity .chevron{transition:none!important}}.dragging .list,.dragging .shade{transition:none!important}
/* brook 12-10 (Otty look, wide + mouse): sidebar rows at the row size, group headers small, semibold and muted. */@media(min-width:761px) and (pointer:fine){#sessions .row b{font-size:var(--size-row)}#sessions .row small{font-size:var(--size-header)}.list h2,.list h3,.list [role=heading]{font-size:var(--size-header);font-weight:600;color:var(--muted)}}
/* brook 12-10 (Mac app glass, docs/mac-app.md): in the app (apps/phi-mac adds .is-mac-app) the window shows the blurred desktop
   (macOS vibrancy), so the page is see-through: side panels a faint tint, the chat a floating card. Phone and browser: unchanged. */
@media(min-width:761px){html.is-mac-app{background:transparent!important}.is-mac-app body,.is-mac-app .app{background:transparent}.is-mac-app .list,.is-mac-app .inspector{background:var(--mac-side-tint)}
.is-mac-app .card{background:var(--bg);border-radius:var(--mac-card-radius);box-shadow:var(--mac-card-shadow);margin:var(--mac-card-margin);margin-left:0}.is-mac-app body.side-hidden .card{margin-left:var(--mac-card-margin)}}
/* brook 12-11 (Otty's measured look, docs/mac-app.md "Mac look"): the Mac app's sidebar and inspector use Otty's values, all in
   the --otty-* variables (theme [mac-app], core/css/00-theme.ts macVars). Mac app only (.is-mac-app, wide); iPhone, iPad and the browser page are unchanged. */
@media(min-width:761px){html.is-mac-app .list{width:var(--otty-side-w);font-size:var(--otty-font)}html.is-mac-app body.side-hidden .list{margin-left:calc(-1 * var(--otty-side-w))}
html.is-mac-app .inspector{width:var(--insp-w,var(--otty-insp-w));font-size:var(--otty-font);line-height:var(--otty-line)}html.is-mac-app body.insp-open .main{margin-right:var(--insp-w,var(--otty-insp-w))}html.is-mac-app .insp-grip{right:calc(var(--insp-w,var(--otty-insp-w)) - 7px)}
/* brook 12-13 (Otty's window, apps/phi-mac overlay title bar): no system title bar, so the page's own top strip shows the
   session name centred, 33 px like Otty's; the traffic lights float over the sidebar's top, so its buttons start after them. */
html.is-mac-app #titleTabs{min-height:33px;padding:0 12px}html.is-mac-app .title-tab{color:var(--titlebar-foreground);font-weight:500}
html.is-mac-app .list-head{min-height:33px;padding-left:72px}
html.is-mac-app #sessions .row{min-height:0;height:var(--otty-row-h);padding:var(--otty-row-pad);gap:6px}html.is-mac-app #sessions .row b{font-size:var(--otty-font);line-height:var(--otty-line);font-weight:400}
html.is-mac-app #sessions .row small,html.is-mac-app #sessions .row-ic,html.is-mac-app #sessions .row-more{display:none}
html.is-mac-app #sessions .row-group{font-size:var(--otty-header);font-weight:600;color:var(--muted);padding:6px 10px 2px}
html.is-mac-app .inspector *{font-size:var(--otty-font)!important}html.is-mac-app .inspector h2{font-size:var(--otty-header)!important;color:var(--muted)}
html.is-mac-app .insp-path{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:normal}html.is-mac-app .insp-row{min-height:var(--otty-act-h);padding:0 8px;align-content:center}}
`;
