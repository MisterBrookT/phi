# Decisions

Why phi is the way it is. New entries go at the bottom: date, the decision, why, and what it costs. Never edit an old entry; to change a decision, add a new one that says which it replaces. Rules themselves live in the docs and tests; this file keeps the why.

## 2026-12-08: the inspector is the full view

- **Decision:** the inspector shows things in full. Its Todo lists every item: done ones muted, the current one bold, and the rest as they are. The 4u items show there in every session.
- **Why:** the footer line and strips are the summary; the inspector is where brook goes to see everything at a glance. On iPad it showed items 1–5 of 9, and 4u was missing.
- **Cost:** a long list scrolls inside the inspector.

## 2026-12-13: one keymap for both pages, Otty's keys

- **Decision:** one table (`plugins/remote/web/core/js/14-keymap.ts`) for today's page and the new page. Its keys are Otty's defaults plus brook's Otty config: ⌘⇧P palette, ⌘⇧O open quickly, ⌘T/⌘W/⌘⇧T tabs, ⌘⇧[ ⌘⇧] and ⌘1-9, ⌘⇧L tabs panel, ⌘⇧I details, ⌘D/⌘⇧D split, ⌘F/⌘G find, ⌘⇧F search everywhere, ⌘K clear. Files moved to ⌘E, the switcher to ⌘⇧O. Keys a desktop browser keeps have a ⌃⇧ fallback (⌃⇧T, ⌃⇧W), keys iPadOS keeps a ⌃ fallback (⌃W). In a terminal tab ⌃ keys go to the terminal. Settings > Keyboard lists and rebinds every action; ⌘⇧P lists them with their keys.
- **Why:** each page had its own keys (the new page hand-rolled ⌘T/⌘W/⌘F/⌘1-9), and Phi.app should feel like Otty. Phi.app's menu leaves these keys to the page (apps/phi-mac).
- **Cost:** in a browser and on iPad a few tab keys need ⌃ (shown in Settings and the palette). This replaces 2026-12-08's "never bind ⌘W/⌘T": they are bound, with fallbacks.

## 2026-12-08: a link opens as a tab beside the chat

- **Decision:** tapping a link opens it as a tab in the focused pane; ⌘+tap opens it in the browser; a site that refuses framing opens in the browser. The link-open setting is removed.
- **Why:** three settings times two gestures was too many ways to do one thing, and tabs already exist.
- **Cost:** no per-device choice of link behavior.

## 2026-12-08: sign-in: pair first, then offer Face ID

- **Decision:** a new device pairs with the link from `/rc pair` (shown as text, and as a QR). Right after pairing the page offers "Use Face ID next time?". After that, Face ID comes first. No copy-to-clipboard anywhere.
- **Why:** this is the order normal apps use. Showing Face ID before any passkey existed gave iOS's confusing "no passkeys" sheet.
- **Cost:** the pairing link shows in the session log; `/rc reset` replaces it.

## 2026-12-08: compact sidebar and inspector, like Otty

- **Decision:** the sidebar defaults to 240px and the inspector to 280px (drag to resize stays). Secondary text (session paths, inspector rows and sections) is one step below the chat size (`--size-sm`); row padding is tighter; touch targets stay 44pt. The chat keeps its size. This replaces "one font size everywhere, including the inspector" (12-05).
- **Why:** the side panels took too much width from the chat, and same-size secondary text made them heavy.
- **Cost:** two text sizes instead of one; the font-size setting still moves both.

## 2026-12-09: Phi Proactive keeps bundle id dev.brook.phi-proactive and its signing certificate

- **Decision:** the app's bundle id (`dev.brook.phi-proactive`) and signing identity (the first codesigning identity, today "TapTalk Dev") in `scripts/phi-proactive-app/install.sh` are fixed. A test fails if either changes unless this file has a new entry naming the new value. Without the grant the checker asks once (opens the Full Disk Access pane, one 4u item, meta `fda_asked`) and skips WeChat/DingTalk reads, so macOS never pops its per-app prompt.
- **Why:** the project rename changed the bundle id, which silently dropped Full Disk Access; macOS then asked "would like to access data from other apps" on every daemon restart until brook granted it again (12-09 00:30).
- **Cost:** renaming the app or changing the certificate needs a decision entry and a new grant by hand.

## 2026-12-09: a test file always ends; the night brings its own browsers

- **Decision:** every `node --test` a script spawns takes `TEST_FLAGS` from `scripts/test-run.mjs` (`--test-force-exit` and a per-test timeout); `tests/scripts/flow-suite-exit.test.mjs` fails on any spawn without them. The Mac's 04:00 job installs the Chromium that perf drives in its worktree after `npm ci`.
- **Why:** the 12-08 night hung on four WebKit files that pass alone. The shared cause was not CPU load or ports (every hub listens on port 0). WebKit was missing from the shared Playwright cache, which any `playwright install` elsewhere prunes. So every WebKit test failed at launch, its `t.after` threw on the missing browser before `hub.close()`, the open hub socket kept node alive, and `node --test` waited on that file forever at 0% CPU. Earlier "hangs under load" (flow-survives-reload, flow-composer-actions) are the same kind of file: a failure whose leftover handle blocks exit. Force-exit makes a red test end as red instead of as a stall, whatever handle a test leaks.
- **Cost:** a test that leaks a handle no longer shows up as a hang; it passes or fails on its own assertions. The night downloads browsers once when the cache lacks them (~1 min).

## 2026-12-09: one 4u intake for outside senders

- **Decision:** outside senders (mlschedule's watch first) add and resolve 4u items only through `scripts/4u.mjs` or `POST /api/foryou/intake`, both one function, contract in `method/4u-intake.md`. The sender keeps its watch; phi owns delivery. Dedupe is source + key on the existing `source_key` column (`intake:<source>:<key>`).
- **Why:** one door means one dedupe rule and one place to change delivery, instead of each tool writing foryou.db its own way.
- **Cost:** the contract is frozen; changing it needs a new entry here and the senders updated.

## 2026-12-09: a page change runs every browser test of the page areas

- **Decision:** a PR that touches a page input (`RELAY_INPUTS`) runs every chromium pr-tier test tagged `@area ui-phone` or `relay/pins`, wherever the file lives (`test-run.mjs --page`, `PAGE_AREAS`), not only the files under `tests/remote/web/`. A file is a browser file only when it imports a browser helper; naming one in a string no longer counts.
- **Why:** 8 files went red on main unseen: 5 pr-tier browser files under `remote/hub`, `remote/session` and `transports/` that no PR run selected, and the commit-tier `flow-no-fixed-waits` that mentioned `helpers/ui-net.mjs` in a string, so the hook and CI dropped it as a browser file. They ran only in the nightly. Choosing by `@area` reuses tags every file already has. That beats a second path list or moving files between tiers.
- **Cost:** page PRs run 77 browser files instead of 28 (about 3 min on the Mac, inside the 16 min job). Pixel goldens and `@real` files (ffmpeg, Mac fonts) still run only in the nightly.

## 2026-12-09: base and personal plugins; the hub finds plugins/<name>/hub.ts

- **Decision:** phi is a base (core, remote, the small general extensions, `state/`) and personal plugins (docs/architecture.md). The base never imports a personal plugin, lazily or not (dependency-cruiser rule `base-imports-personal`). The one public API between them is `core/hub-plugin.ts`: a plugin that adds phone routes ships `plugins/<name>/hub.ts` exporting `hub` and `relay`; the hub service loads every such file and its restart hash walks them too.
- **Why:** the personal plugins should become their own package; the hub service had foryou, accounts and behavior hard-wired by path, and web search imported phi-anthropic's auth.
- **Cost:** a plugin's hub part is found by file name, so a misnamed file is silently not loaded (the service log lists `plugins=`). The accounts rows and the usage poll are `plugins/account/hub.ts` (`hub`, `relay`, and `job`: a background job the service starts once). A plugin's phone page pieces are `plugins/<name>/web.ts` (`web`: css and js pieces, each placed right after a named base piece). The relay Worker is bundled by wrangler, so those files cannot be found at run time: `plugins/installed-web.ts` is the install list, the one file allowed to name them (like package.json `pi.extensions`).

## 2026-12-08: the inspector is open by default on wide screens

- **Decision:** with no saved choice (first visit), the inspector shows wherever it docks beside the chat (iPad, monitor; wider than 760px). Closing it is remembered as before. iPhone is unchanged: a swipe-in panel, hidden by default.
- **Why:** the inspector is the full view (helpers, jobs, todo, every 4u item); hiding it by default made it easy to miss.

## 2026-12-11: one Mac app: Phi.app runs the launchd jobs, signed with a fixed certificate

- **Decision:** replaces 12-09 "Phi Proactive keeps bundle id ...". The separate launcher app is gone. launchd runs the 4u daemon and msgsync as `/Applications/Phi.app/Contents/MacOS/phi-mac --run <cmd> [args]` (no window, no Dock icon). `apps/phi-mac/build.sh` signs Phi.app with "TapTalk Dev", identifier `dev.brook.phi`, and `check-sign.sh` fails the build if the signature is ad hoc or the leaf certificate differs from the pinned one.
- **Why:** brook 12-11: "no separate app". One app, one macOS identity, one Full Disk Access grant ("Phi").
- **Cost:** a new certificate needs a new pinned leaf in `build.sh`, an entry here, and the grant again by hand.

## 2026-12-26: outside senders only resolve 4u items

- **Decision:** replaces the add half of 12-09 "one 4u intake for outside senders". An outside add is refused; a sender may only resolve an item it already has.
- **Why:** brook 12-16: only he puts items on his 4u list.
- **Cost:** a tool that wants his attention needs another way to reach him.

## 2026-12-26: only merged code reaches the phone page

- **Decision:** the relay deploys from a release, or by hand from a clean checkout whose HEAD is in origin/main. No bypass, and no deploy on commit.
- **Why:** 4u 11-10: a worktree branch went live. The branch name was the only check, and only in the commit hook.
- **Cost:** a page change cannot be tried on the live relay before it is merged; `npm run sim` and the browser tests are for that.
