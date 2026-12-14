# ios-ui-tests

iOS Simulator harness for the phone page. Not shipped.

## How it is built

`project.yml` (XcodeGen) makes `PhiRemoteUI.xcodeproj` with three targets:

- `PhiTimeline` (`Timeline/`): a WKWebView app on the dev server, used by `scripts/sim app`.
- `PhiRemoteTestHost` (`App/`) + `Tests/RemoteSafariTests.swift`: XCUITests run by `scripts/verify-remote-simulator.sh` against a fixture hub (`scripts/remote-simulator-fixture.mjs`).

## Data flow

Simulator app -> local hub / sim dev server (`scripts/sim-dev.mjs`) -> page from `plugins/remote/web`.
