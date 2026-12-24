#!/bin/sh
# Builds the prototype to /home/user/msg-out, ready for publishing as an artifact.
set -e
cd "$(dirname "$0")/.."
pnpm exec vite build --config msg-standalone/vite.config.ts > /tmp/msg-build.log 2>&1 || { grep -iE -A8 "error" /tmp/msg-build.log | head -40; exit 1; }
sed -i -E 's#url\((\.\.)?/brand/[^)]*\)#none#g' /tmp/msg-dist/assets/*.css
rm -rf /tmp/msg-dist/brand /tmp/msg-dist/THIRD_PARTY_NOTICES.txt /home/user/msg-out
cp -r /tmp/msg-dist /home/user/msg-out
find /home/user/msg-out -type f | xargs ls -la
