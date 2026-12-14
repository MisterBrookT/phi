#!/bin/bash
# Run TLC on one cfg (default PhoneSync). Needs java + tla2tools.jar (TLA2TOOLS or ~/.local/lib/tla2tools.jar).
cd "$(dirname "$0")"
J=${JAVA:-$(command -v java)}; [ -x /opt/homebrew/opt/openjdk/bin/java ] && J=${JAVA:-/opt/homebrew/opt/openjdk/bin/java}
cfg=${1:-PhoneSync}
exec "$J" -XX:+UseParallelGC -cp "${TLA2TOOLS:-$HOME/.local/lib/tla2tools.jar}" tlc2.TLC -workers auto -deadlock -noGenerateSpecTE \
  -config "$cfg.cfg" -metadir "${TMPDIR:-/tmp}/tlc-$cfg-$$" PhoneSync.tla
