#!/bin/sh
# Builds the prototype to /home/user/stats-out, ready for publishing as an artifact.
set -e
cd "$(dirname "$0")/.."
pnpm exec vite build --config stats-standalone/vite.config.ts > /tmp/stats-build.log 2>&1 || { grep -iE -A8 "error" /tmp/stats-build.log | head -40; exit 1; }
sed -i -E 's#url\((\.\.)?/brand/[^)]*\)#none#g' /tmp/stats-dist/assets/*.css
rm -rf /tmp/stats-dist/push-sw.js /tmp/stats-dist/start.js /tmp/stats-dist/brand /tmp/stats-dist/THIRD_PARTY_NOTICES.txt /home/user/stats-out
cp -r /tmp/stats-dist /home/user/stats-out
find /home/user/stats-out -type f | xargs ls -la
