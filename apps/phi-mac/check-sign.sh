#!/bin/sh
# check-sign.sh <app> <identifier> <leaf sha1>: fails if the app is ad hoc signed, has another identifier, or another
# leaf certificate (any of these drops the Full Disk Access grant on 'Phi').
app=$1 ident=$2 leaf=$3
info=$(codesign -dv "$app" 2>&1) || { echo "check-sign: $app is not signed" >&2; exit 1; }
case "$info" in *Signature=adhoc*|*adhoc*) echo "check-sign: $app is ad hoc signed" >&2; exit 1;; esac
got=$(printf '%s\n' "$info" | sed -n 's/^Identifier=//p')
[ "$got" = "$ident" ] || { echo "check-sign: identifier $got, want $ident" >&2; exit 1; }
got=$(codesign -d -r- "$app" 2>&1 | sed -n 's/.*certificate leaf = H"\([0-9a-f]*\)".*/\1/p')
[ "$got" = "$leaf" ] || { echo "check-sign: leaf certificate ${got:-none}, want $leaf" >&2; exit 1; }
codesign --verify --strict "$app" || { echo "check-sign: signature does not verify" >&2; exit 1; }
