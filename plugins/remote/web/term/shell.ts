// Terminal page markup around the style and script (brook 12-11: every tab is a terminal; the chat page is gone).
export const head = String.raw`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="phi"><meta name="theme-color" content="#1c1c1e">
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon.png">
<title>phi</title>
`;

export const body = String.raw`</style></head><body>
<div class="login" id="login" hidden><div><img class="login-icon" src="/icon.svg" alt="phi"><p id="loginHelp">Token from <code>/rc</code> on your Mac</p><input id="token" autocomplete="off" autocapitalize="off" placeholder="Access token"><button type="button" id="save">Connect</button></div></div>
<div id="app">
<header id="titlebar" data-tauri-drag-region="deep"><button type="button" class="icon-btn" id="btn-side" title="Toggle sidebar" aria-label="Toggle sidebar"></button><span id="wtitle"></span><span class="title-gap"></span><button type="button" class="icon-btn" id="btn-settings" title="Settings" aria-label="Settings"></button><button type="button" class="icon-btn" id="btn-details" title="Toggle details" aria-label="Toggle details"></button></header>
<aside id="side" aria-label="Tabs"></aside><div class="edge" id="side-edge"></div>
<main id="terms"><div id="search" hidden><input placeholder="Find (Enter, Shift+Enter)" aria-label="Find"></div></main>
<div class="edge" id="details-edge"></div><aside id="details" aria-label="Details"></aside>
<div id="keybar"><button type="button" data-k="esc">Esc</button><button type="button" data-k="tab">Tab</button><button type="button" data-k="ctrl" id="k-ctrl">Ctrl</button><button type="button" data-k="left" aria-label="Left">←</button><button type="button" data-k="up" aria-label="Up">↑</button><button type="button" data-k="down" aria-label="Down">↓</button><button type="button" data-k="right" aria-label="Right">→</button><button type="button" data-k="slash">/</button></div>
<div id="scrim"></div>
</div>
<div id="settings" role="dialog" aria-label="Settings" hidden><div class="sheet"></div></div>
<p id="note" role="status" hidden></p>
<script>`;

export const foot = String.raw`</script></body></html>`;
