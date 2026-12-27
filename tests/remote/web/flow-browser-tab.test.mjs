// @area ui-phone @speed pr
// brook's browser tab, step 1, 2026-12-27 (webtab/BRIEF.md): "Toolbar in the web tab ...: back, forward, reload, address, Open in Safari";
// "Address field: Enter opens"; "'+': an entry 'Browser' opens an empty tab: the address field with focus, and below it the Mac pages
// this session posted"; "Tab rules as file tabs: one tap on a link reuses the preview tab, a double tap or a typed address keeps it, the
// same address never opens twice, x goes back to the chat, tabs return after a reload, the chat keeps its scroll and draft";
// "Do not show a button that lies"; "every target 44 px". tools, same day: no port opens by typing.
// Sizes: iPhone 402, iPad 1180, monitor 1920 in Chromium; the iPad also in WebKit (flow-browser-tab-webkit).
import "../../helpers/hermetic.mjs";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { browserTabRules } from "../../helpers/browser-tab.mjs";

useBrowser();
for (const [width, height, finger] of [[402, 874, true], [1180, 820, true], [1920, 1080, false]]) browserTabRules(newPage, { width, height, finger });
