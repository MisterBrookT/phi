# ios-ui-tests

iOS Simulator harness for the phone page. Not shipped.

## How it is built

`project.yml` (XcodeGen) makes `PhiRemoteUI.xcodeproj` with two targets:

- `PhiRemoteTestHost` (`App/`) + `Tests/RemoteSafariTests.swift`: XCUITests run by `scripts/verify-remote-simulator.sh` against a fixture hub (`scripts/remote-simulator-fixture.mjs`).

## Data flow

Safari in the Simulator -> the fixture hub -> page from `plugins/remote/web`.
