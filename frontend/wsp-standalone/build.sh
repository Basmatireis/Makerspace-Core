#!/bin/sh
# Builds the prototype to /home/user/wsp-out, ready for publishing as an artifact.
set -e
cd "$(dirname "$0")/.."
pnpm exec vite build --config wsp-standalone/vite.config.ts > /tmp/wsp-build.log 2>&1 || { grep -iE -A8 "error" /tmp/wsp-build.log | head -40; exit 1; }
sed -i -E 's#url\((\.\.)?/brand/[^)]*\)#none#g' /tmp/wsp-dist/assets/*.css
rm -rf /tmp/wsp-dist/brand /tmp/wsp-dist/THIRD_PARTY_NOTICES.txt /home/user/wsp-out
cp -r /tmp/wsp-dist /home/user/wsp-out
find /home/user/wsp-out -type f | xargs ls -la
