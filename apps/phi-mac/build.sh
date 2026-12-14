#!/bin/sh
# Builds Phi.app and signs it with brook's stable certificate, never ad hoc (brook 12-11: "no separate app").
# Full Disk Access is tied to the signature (identifier + leaf certificate); launchd runs the 4u daemon and msgsync
# as `Phi --run ...`, so an ad hoc or re-keyed build would silently drop their grant. The check below fails the build
# instead. A new certificate: update LEAF here and add a docs/decisions.md entry. Install: build.sh --install.
set -e
cd "$(dirname "$0")"
IDENTITY="TapTalk Dev"
IDENT=dev.brook.phi
LEAF=94d6c11a186fcb585d95dc03140ab311e3111a5b
app=target/release/bundle/macos/Phi.app
cargo tauri build --bundles app
codesign --force --sign "$IDENTITY" --identifier "$IDENT" "$app"
sh ./check-sign.sh "$app" "$IDENT" "$LEAF"
if [ "${1:-}" = --install ]; then
  rm -rf /Applications/Phi.app && cp -R "$app" /Applications/Phi.app
  sh ./check-sign.sh /Applications/Phi.app "$IDENT" "$LEAF"
fi
echo "ok: $app signed by $IDENTITY ($IDENT)"
