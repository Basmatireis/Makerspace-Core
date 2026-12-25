#!/bin/sh
# Builds the prototype to /home/user/mch-out, ready for publishing as an artifact.
set -e
cd "$(dirname "$0")/.."
pnpm exec vite build --config mch-standalone/vite.config.ts > /tmp/mch-build.log 2>&1 || { grep -iE -A8 "error" /tmp/mch-build.log | head -40; exit 1; }
sed -i -E 's#url\((\.\.)?/brand/[^)]*\)#none#g' /tmp/mch-dist/assets/*.css
rm -rf /tmp/mch-dist/brand /tmp/mch-dist/THIRD_PARTY_NOTICES.txt /home/user/mch-out
cp -r /tmp/mch-dist /home/user/mch-out
find /home/user/mch-out -type f | xargs ls -la
