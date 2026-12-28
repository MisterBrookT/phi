// Phone page base and window frame, from the theme's [window], [container], [tab] sections (core/css/00-theme.ts,
// docs/themes.md). No backdrop-filter: a web page has nothing behind it to blur.
export default String.raw`[hidden]{display:none!important}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{height:100%;margin:0;overflow-x:hidden;overscroll-behavior:none}
/* brook 12-08 iPhone Home Screen app: iOS 26 standalone (viewport-fit=cover + black-translucent) can start with a viewport shorter than the screen and leave an empty band under the footer (WebKit 301108/301994). A root as tall as the large viewport (100lvh) makes iOS give the app the whole screen; browser tabs are untouched. */@media(display-mode:standalone){html,body{height:min(100lvh,100% + 99*var(--safe-inset))}}
/* brook 12-08 iPad Home Screen app: iOS 26 lays its scroll edge effect (a progressive blur) over the top of a standalone web app installed with black-translucent, about 40pt past the status bar, whatever the page does (github.com/rexdotsh/ios-pwa-top-blur, WebKit 329103). The page no longer asks for black-translucent (brook 12-28; Apple: WebKit 317153): a new install starts below the status bar, has no top inset, and needs no band. An icon added before keeps the old style, so it has an inset, and only there top bars start below the band. */@media(display-mode:standalone){:root{--edge-band:min(40px,99*var(--safe-inset))}}
body{font:var(--size)/1.45 var(--font-ui);background:var(--window-surface);color:var(--text);overflow:hidden;-webkit-font-smoothing:antialiased}
button,textarea,input{font:inherit;color:inherit}button{border:0;background:none;cursor:pointer}
.app{position:fixed;inset:0 0 var(--keyboard-offset,0px);display:flex;background:var(--window-surface)}
.card{flex:1;min-height:0;display:flex;flex-direction:column;position:relative;background:var(--container-background);border:var(--container-border);border-radius:var(--container-radius);box-shadow:var(--container-shadow);overflow:hidden}
@media(min-width:761px){.card{margin:var(--container-margin);margin-left:0}body.side-hidden .card{margin-left:var(--container-margin)}}
@media(max-width:760px){.card{margin:0 8px 8px}}
.chat,.composer,.ws-pane,.ws-term,.msg .bubble,.tool{font-family:var(--font-prose);font-size:var(--size)}
/* Font roles: Otty has token.font-ui (chrome) and token.font-mono (the terminal): the conversation, input, code and tools use mono. */
.ws-pane,.ws-term,.tool,.rich pre{font-family:var(--font-mono)}.rich h1,.rich h2,.rich h3,.rich h4{font-family:var(--font-heading)}
.title-tabs{display:flex;justify-content:center;align-items:center;gap:6px;min-height:calc(var(--safe-top) + 34px);padding:var(--safe-top) 12px 0;flex:none}
.title-tab{max-width:40%;padding:3px 12px;border-radius:var(--tab-radius);color:var(--titlebar-foreground);font:var(--tab-font-weight) var(--size)/1.4 var(--font-ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border:1px solid transparent}
.title-tab.on{color:var(--tab-active-foreground);font-weight:var(--tab-active-font-weight)}.title-tabs:has(.title-tab+.title-tab) .title-tab.on{background:var(--tab-active-background);border:var(--tab-active-border);box-shadow:var(--tab-active-shadow)}
/* brook 12-26 (Phi next): the iPhone's title bar has a visible way to the session list. It is 7em wide; the bar keeps 7em free on both sides, so the name is centred, and a long name takes the right one. */.open-sessions{display:none}
@media(max-width:760px){.title-tabs{min-height:calc(var(--safe-top) + 44px)}.title-tab{max-width:none;min-width:0}.title-tabs::before,.title-tabs::after{content:'';flex:1 0 calc(var(--size)*7 - 18px)}.title-tabs::after{flex-shrink:9999}.open-sessions{display:block;position:absolute;left:0;top:var(--safe-top);width:7em;height:44px;padding:0 0 0 14px;text-align:left;white-space:nowrap;font:400 var(--size)/1.4 var(--font-ui);color:var(--palette-link)}}
.row-wrap{border:1px solid transparent}.row-wrap.on{background:var(--tab-active-background);border:var(--tab-active-border);box-shadow:var(--tab-active-shadow)}
#sessions .row-wrap.on .row b{color:var(--tab-active-foreground);font-weight:var(--tab-active-font-weight)}
.row-wrap{transition:background var(--hover-time)}.row-wrap:not(.on):is(:hover,:active){background:var(--hover-fill)}
`;
