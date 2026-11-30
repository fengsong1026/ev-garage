#!/usr/bin/env bash
# Run a trip export with a local log and a macOS notification.
# Override for testing:
#   COLLECT_COMMAND='true' NOTIFY=0 npm run collect:notify
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." >/dev/null 2>&1 && pwd -P)"
LOG_DIR="${LOG_DIR:-$ROOT/logs}"
NOTIFY="${NOTIFY:-1}"
COLLECT_COMMAND="${COLLECT_COMMAND:-npm run collect:trip:fresh}"

umask 077
mkdir -p "$LOG_DIR"
chmod 700 "$LOG_DIR"

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
LOG_FILE="$LOG_DIR/collect-$TIMESTAMP-$$.log"

notify() {
  if [[ "$NOTIFY" != "1" ]]; then
    return
  fi
  if command -v osascript >/dev/null 2>&1; then
    osascript -e "display notification \"$1\" with title \"ev-garage\"" >/dev/null 2>&1 || true
  fi
}

cd "$ROOT"

if bash -c "$COLLECT_COMMAND" >>"$LOG_FILE" 2>&1; then
  notify "行程采集完成"
  echo "Export succeeded. Log: $LOG_FILE"
else
  code=$?
  notify "行程采集失败，退出码 $code"
  echo "Export failed (exit $code). Log: $LOG_FILE" >&2
  exit "$code"
fi