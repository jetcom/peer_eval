#!/bin/bash
# Records the tutorial videos, each with a .vtt caption file. The instructor
# ones go to backend/tutorials, which the app serves to signed-in instructors
# only; the sign-in video anyone may watch goes to frontend/public/tutorials.
#
# Like scripts/landing-screenshots/run.sh, this stands up a throwaway copy of
# the app outside the Dropbox checkout on a fresh SQLite database seeded with
# two fictional classes. record.js then drives it in headless Chrome while
# recording the screen, speaks each step's narration with Kokoro (a local,
# Apache-licensed text-to-speech model), and ffmpeg joins the two. Nothing
# touches real data, keys or email.
#
# Needs: Google Chrome, ffmpeg, uv (fetches Python and Kokoro on first use,
# about 1 GB), free ports 3000 and 3001.
# Usage: scripts/tutorial-videos/run.sh            record every tutorial
#        scripts/tutorial-videos/run.sh progress   record only the named ones
#        scripts/tutorial-videos/run.sh serve      just run the demo app (for editing record.js)
# The narrator is the Kokoro voice am_michael. VOICE=<name> picks another
# Kokoro voice (af_heart, af_bella, ...) or a macOS one such as "Ava (Premium)". Apple licenses
# macOS voices for personal, non-commercial use only, so keep to Kokoro for
# anything published.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
SEEDS="$REPO/scripts/landing-screenshots"
export WORK=${WORK:-${TMPDIR:-/tmp}/peereval-tutorial-videos}
DB="file:$WORK/demo.db"
rm -rf "$WORK/out" && mkdir -p "$WORK/out"

echo "== copying app to $WORK"
rsync -a --delete --exclude node_modules --exclude build --exclude '.env*' --exclude '*.db' --exclude '*.db-journal' --exclude '/backend/tutorials' \
  "$REPO/frontend" "$REPO/backend" "$WORK/"
(cd "$WORK/backend" && env -u DATABASE_URL npm ci --no-audit --no-fund --silent)
(cd "$WORK/frontend" && npm ci --no-audit --no-fund --silent)
mkdir -p "$WORK/shots" && (cd "$WORK/shots" && npm init -y >/dev/null && npm i puppeteer-core --no-audit --no-fund --silent)
export NODE_PATH="$WORK/backend/node_modules:$WORK/shots/node_modules"

echo "== fresh database"
rm -f "$WORK/demo.db"
(cd "$WORK/backend" && DATABASE_URL="$DB" npx prisma db push --skip-generate >/dev/null && DATABASE_URL="$DB" node prisma/seed.js >/dev/null)

echo "== starting servers"
export JWT_SECRET=local-demo-only
(cd "$WORK/backend" && DATABASE_URL="$DB" NODE_ENV=development PORT=3001 FRONTEND_URL=http://localhost:3000 \
  RESEND_API_KEY=re_local_dummy node server.js > "$WORK/backend.log" 2>&1) &
(cd "$WORK/frontend" && BROWSER=none PORT=3000 npx react-scripts start > "$WORK/frontend.log" 2>&1) &
trap 'echo "== stopping servers"; pkill -f "$WORK/backend/node_modules" || true; pkill -f "$WORK/frontend/node_modules" || true; lsof -tnP -iTCP:3000 -iTCP:3001 -sTCP:LISTEN | xargs kill 2>/dev/null || true' EXIT
until curl -sf localhost:3001/api/health >/dev/null; do sleep 1; done
until curl -sf localhost:3000 >/dev/null; do sleep 2; done
sleep 3

echo "== seeding fictional classes"
rm -f "$WORK/tokens.json"
(cd "$WORK/backend" && DATABASE_URL="$DB" node "$SEEDS/seed-phases-class.js" && DATABASE_URL="$DB" node "$SEEDS/seed-assignments-class.js")

if [[ "${1:-}" == serve ]]; then
  echo "== demo app is up at http://localhost:3000 (WORK=$WORK). Ctrl-C to stop."
  while true; do sleep 3600; done
fi

echo "== recording"
# caffeinate keeps the Mac awake; a sleep mid-take freezes the recording
if command -v caffeinate >/dev/null; then caffeinate -ims node "$HERE/record.js" "$@"; else node "$HERE/record.js" "$@"; fi

echo "== exporting to backend/tutorials"
mkdir -p "$REPO/backend/tutorials"
cp "$WORK"/out/*.mp4 "$WORK"/out/*.vtt "$REPO/backend/tutorials/" 2>/dev/null || true
if [[ -d "$WORK/out/public" ]]; then
  mkdir -p "$REPO/frontend/public/tutorials"
  cp "$WORK"/out/public/* "$REPO/frontend/public/tutorials/"
fi
ls -la "$REPO/backend/tutorials" "$REPO/frontend/public/tutorials"
