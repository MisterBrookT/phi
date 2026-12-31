import c00 from "./core/css/00-theme.ts";
import c01 from "./core/css/01-base.ts";
import c04 from "./core/css/02-sessions.ts";
import c05 from "./core/css/03-chat.ts";
import cBlocks from "./core/css/04-blocks.ts";
import c07 from "./features/files/css/05-files-images.ts";
import c08 from "./core/css/06-composer.ts";
import cTree from "./core/css/07-board-tree.ts";
import c10 from "./core/css/08-helpers.ts";
import c10b from "./features/todo-bar/css/08-helpers-todo.ts";
import c11 from "./core/css/09-model-chip-strip.ts";
import c12 from "./core/css/10-sheets.ts";
import cModelRoles from "./core/css/10b-model-roles.ts";
import c13 from "./core/css/11-layout-wide.ts";
import c14 from "./core/css/12-icons.ts";
import c18 from "./features/exp-doodle/css/13d-doodle.ts";
import c19 from "./core/css/14-lines-misc.ts";
import c20 from "./core/css/15-split-moved.ts";
import c21 from "./features/settings/css/16-settings.ts";
import c22 from "./features/footer/css/17-footer-talk.ts";
import cSide from "./features/side/css/21-side.ts";
import jSideChat from "./features/side/js/48-side.ts";
import c23 from "./features/snip/css/18-snip.ts";
import c25 from "./features/switcher/css/20-controls-switcher.ts";
import j01 from "./core/js/01-core-api.ts";
import j01c from "./core/js/01c-device.ts";
import jKeys from "./core/js/14-keymap.ts";
import jPalette from "./core/js/16-palette.ts";
import jOpenQuickly from "./core/js/16b-open-quickly.ts";
import j02 from "./core/js/02-stream.ts";
import j03 from "./features/status-row/js/03-status-row.ts";
import j04 from "./features/exp-doodle/js/04a-doodle.ts";
import jSide from "./core/js/07-side-model.ts";
import jTree from "./core/js/07b-board-tree.ts";
import jSideGroups from "./core/js/07c-side-groups.ts";
import j10 from "./core/js/08-sessions.ts";
import j11 from "./core/js/09-chat.ts";
import j13 from "./core/js/09c-chat-lines.ts";
import j14 from "./features/ask-cards/js/10-ask-cards.ts";
import j16 from "./core/js/12-render-chat.ts";
import j17 from "./core/js/13-chat-images.ts";
import j17b from "./core/js/13b-older.ts";
import j18 from "./features/image-viewer/js/14-image-viewer.ts";
import j19 from "./core/js/15-shell-ui.ts";
import j21 from "./core/js/17-sheets-memory.ts";
import j22 from "./core/js/18-theme-links.ts";
import j23 from "./features/web-pane/js/19-web-pane.ts";
import j24 from "./features/settings/js/20-settings.ts";
import j24b from "./features/settings/js/20b-shortcuts.ts";
import j24c from "./features/settings/js/20c-inspector.ts";
import j25 from "./core/js/21-session-menu.ts";
import jNew from "./core/js/21b-new-chat.ts";
import jMenu from "./core/js/21c-menu.ts";
import cNew from "./core/css/13-new-chat.ts";
import cRows from "./core/css/19-rows-files.ts";
import j26 from "./core/js/22-send.ts";
import j27 from "./features/todo-bar/js/23-todo-bar.ts";
import j28 from "./features/footer/js/24-footer.ts";
import j29 from "./features/snip/js/25-snip.ts";
import j30 from "./features/settings/js/26-accounts.ts";
import jGateway from "./features/settings/js/27-gateway.ts";
import j31 from "./core/js/27-model.ts";
import jModelRoles from "./core/js/27b-model-roles.ts";
import j32 from "./core/js/28-composer.ts";
import j33 from "./core/js/29-keys.ts";
import j33b from "./core/js/29b-keys-chat.ts";
import j34 from "./features/switcher/js/30-switcher.ts";
import j35 from "./core/js/31-submit.ts";
import j36 from "./features/gestures/js/32-gestures.ts";
import j37 from "./features/files/js/33-files.ts";
import j37b from "./features/files/js/33b-pdf.ts";
import jCode from "./features/code/js/35-code.ts";
import jWs1 from "./features/workspace/js/36a-page-state.ts";
import jWs2 from "./features/workspace/js/36b-inspector.ts";
import jWs3 from "./features/workspace/js/36c-tabs.ts";
import jWsInfo from "./features/workspace/js/36f-info.ts";
import jWs4 from "./features/workspace/js/36d-strip.ts";
import jWs5 from "./features/workspace/js/36e-split.ts";
import jWs6 from "./features/workspace/js/36g-file-tabs.ts";
import cWs from "./features/workspace/css/36-workspace.ts";
import jProbe from "./features/path-probe/js/37-path-probe.ts";
import jPasskey from "./features/passkey/js/38-passkey.ts";
import jLucide from "./core/js/01b-lucide.ts";
import tEngine from "./core/js/33-term-engine.ts";
import cPasskey from "./features/passkey/css/38-passkey.ts";
import jStopped from "./features/stopped-list/js/45-stopped-list.ts";
import cStopped from "./features/stopped-list/css/45-stopped-list.ts";
import jInbox from "./features/inbox/js/43-inbox.ts";
import cInbox from "./features/inbox/css/43-inbox.ts";
import jTermMid from "./features/term-middle/js/44-term-middle.ts";
import jTermMidTab from "./features/term-middle/js/45-term-tab.ts";
import cTermMid from "./features/term-middle/css/44-term-middle.ts";
import cTermMidTab from "./features/term-middle/css/45-term-tab.ts";
import jSteps from "./features/steps/js/46-steps.ts";
import cSteps from "./features/steps/css/46-steps.ts";
import j38 from "./core/js/34-boot.ts";

// Every page piece, in page order (CSS cascade and script globals depend on it): [feature, file, text].
// "core" is always on; any other feature can be switched off in features.json.
export const cssPieces: [string, string, string][] = [
	["core", "core/css/00-theme.ts", c00],
	["core", "core/css/01-base.ts", c01],
	["core", "core/css/02-sessions.ts", c04],
	["core", "core/css/03-chat.ts", c05],
	["core", "core/css/04-blocks.ts", cBlocks],
	["files", "features/files/css/05-files-images.ts", c07],
	["core", "core/css/06-composer.ts", c08],
	["core", "core/css/07-board-tree.ts", cTree],
	["core", "core/css/08-helpers.ts", c10],
	["todo-bar", "features/todo-bar/css/08-helpers-todo.ts", c10b],
	["core", "core/css/09-model-chip-strip.ts", c11],
	["core", "core/css/10-sheets.ts", c12],
	["core", "core/css/10b-model-roles.ts", cModelRoles],
	["core", "core/css/11-layout-wide.ts", c13],
	["core", "core/css/12-icons.ts", c14],
	["exp-doodle", "features/exp-doodle/css/13d-doodle.ts", c18],
	["core", "core/css/14-lines-misc.ts", c19],
	["core", "core/css/15-split-moved.ts", c20],
	["settings", "features/settings/css/16-settings.ts", c21],
	["footer", "features/footer/css/17-footer-talk.ts", c22],
	["core", "core/css/13-new-chat.ts", cNew],
	["snip", "features/snip/css/18-snip.ts", c23],
	["core", "core/css/19-rows-files.ts", cRows],
	["switcher", "features/switcher/css/20-controls-switcher.ts", c25],
	["workspace", "features/workspace/css/36-workspace.ts", cWs],
	["passkey", "features/passkey/css/38-passkey.ts", cPasskey],
	["inbox", "features/inbox/css/43-inbox.ts", cInbox],
	["stopped-list", "features/stopped-list/css/45-stopped-list.ts", cStopped],
	["side", "features/side/css/21-side.ts", cSide],
	["term-middle", "features/term-middle/css/44-term-middle.ts", cTermMid],
	["term-middle", "features/term-middle/css/45-term-tab.ts", cTermMidTab],
	["steps", "features/steps/css/46-steps.ts", cSteps],
];

export const jsPieces: [string, string, string][] = [
	["core", "core/js/01-core-api.ts", j01],
	["core", "core/js/01c-device.ts", j01c],
	["core", "core/js/01b-lucide.ts", jLucide],
	["core", "core/js/14-keymap.ts", jKeys],
	["core", "core/js/16-palette.ts", jPalette],
	["core", "core/js/16b-open-quickly.ts", jOpenQuickly],
	["core", "core/js/02-stream.ts", j02],
	["status-row", "features/status-row/js/03-status-row.ts", j03],
	["exp-doodle", "features/exp-doodle/js/04a-doodle.ts", j04],
	["core", "core/js/07-side-model.ts", jSide],
	["core", "core/js/07b-board-tree.ts", jTree],
	["core", "core/js/07c-side-groups.ts", jSideGroups],
	["core", "core/js/08-sessions.ts", j10],
	["core", "core/js/09-chat.ts", j11],
	["core", "core/js/09c-chat-lines.ts", j13],
	["ask-cards", "features/ask-cards/js/10-ask-cards.ts", j14],
	["core", "core/js/12-render-chat.ts", j16],
	["core", "core/js/13-chat-images.ts", j17],
	["core", "core/js/13b-older.ts", j17b],
	["image-viewer", "features/image-viewer/js/14-image-viewer.ts", j18],
	["core", "core/js/15-shell-ui.ts", j19],
	["core", "core/js/17-sheets-memory.ts", j21],
	["core", "core/js/18-theme-links.ts", j22],
	["web-pane", "features/web-pane/js/19-web-pane.ts", j23],
	["settings", "features/settings/js/20-settings.ts", j24],
	["settings", "features/settings/js/20b-shortcuts.ts", j24b],
	["settings", "features/settings/js/20c-inspector.ts", j24c],
	["core", "core/js/21-session-menu.ts", j25],
	["core", "core/js/21b-new-chat.ts", jNew],
	["core", "core/js/21c-menu.ts", jMenu],
	["core", "core/js/22-send.ts", j26],
	["todo-bar", "features/todo-bar/js/23-todo-bar.ts", j27],
	["footer", "features/footer/js/24-footer.ts", j28],
	["snip", "features/snip/js/25-snip.ts", j29],
	["settings", "features/settings/js/26-accounts.ts", j30],
	["settings", "features/settings/js/27-gateway.ts", jGateway],
	["core", "core/js/27-model.ts", j31],
	["core", "core/js/27b-model-roles.ts", jModelRoles],
	["core", "core/js/28-composer.ts", j32],
	["core", "core/js/29-keys.ts", j33],
	["core", "core/js/29b-keys-chat.ts", j33b],
	["switcher", "features/switcher/js/30-switcher.ts", j34],
	["core", "core/js/31-submit.ts", j35],
	["gestures", "features/gestures/js/32-gestures.ts", j36],
	["files", "features/files/js/33-files.ts", j37],
	["files", "features/files/js/33b-pdf.ts", j37b],
	["code", "features/code/js/35-code.ts", jCode],
	["workspace", "features/workspace/js/36a-page-state.ts", jWs1],
	["workspace", "features/workspace/js/36b-inspector.ts", jWs2],
	["workspace", "features/workspace/js/36f-info.ts", jWsInfo],
	["workspace", "features/workspace/js/36c-tabs.ts", jWs3],
	["workspace", "features/workspace/js/36d-strip.ts", jWs4],
	["workspace", "features/workspace/js/36e-split.ts", jWs5],
	["workspace", "features/workspace/js/36g-file-tabs.ts", jWs6],
	["path-probe", "features/path-probe/js/37-path-probe.ts", jProbe],
	["passkey", "features/passkey/js/38-passkey.ts", jPasskey],
	["inbox", "features/inbox/js/43-inbox.ts", jInbox],
	["stopped-list", "features/stopped-list/js/45-stopped-list.ts", jStopped],
	["core", "core/js/33-term-engine.ts", tEngine],
	["term-middle", "features/term-middle/js/44-term-middle.ts", jTermMid],
	["term-middle", "features/term-middle/js/45-term-tab.ts", jTermMidTab],
	["steps", "features/steps/js/46-steps.ts", jSteps],
	["side", "features/side/js/48-side.ts", jSideChat],
	["core", "core/js/34-boot.ts", j38],
];
