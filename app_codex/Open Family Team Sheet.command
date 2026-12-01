#!/bin/zsh
# Finder opens this file in Terminal.
set -eu
cd -- "${0:A:h}"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
export HOST=127.0.0.1 PORT="${PORT:-4173}"
preview_url="http://$HOST:$PORT"

preview_is_ready() {
  curl -fsS --noproxy '*' --max-time 1 "$preview_url/manifest.webmanifest" 2>/dev/null |
    /usr/bin/plutil -extract name raw -o - -- - 2>/dev/null |
    /usr/bin/grep -qx 'Family Team Sheet'
}

if preview_is_ready; then
  exec open "$preview_url"
fi

if ! command -v node >/dev/null || [[ ! -d node_modules/esbuild ]]; then
  print -u2 'Install Node.js 22 or newer and run npm ci in the app_codex folder, then open this launcher again.'
  exit 1
fi

node tools/dev.mjs &
preview_pid=$!
trap 'kill "$preview_pid" 2>/dev/null || true' EXIT
trap 'exit 0' HUP INT TERM
while kill -0 "$preview_pid" 2>/dev/null; do
  if preview_is_ready; then
    open "$preview_url"
    print 'Family Team Sheet is open. Leave this Terminal window open while using the preview.'
    break
  fi
  sleep 0.3
done
wait "$preview_pid"
