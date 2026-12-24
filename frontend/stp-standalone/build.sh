#!/bin/sh
# Builds the prototype to /home/user/stp-out, ready for publishing as an artifact.
set -e
cd "$(dirname "$0")/.."
pnpm exec vite build --config stp-standalone/vite.config.ts > /tmp/stp-build.log 2>&1 || { grep -iE -A8 "error" /tmp/stp-build.log | head -40; exit 1; }
sed -i -E 's#url\((\.\.)?/brand/[^)]*\)#none#g' /tmp/stp-dist/assets/*.css
rm -rf /tmp/stp-dist/brand /tmp/stp-dist/THIRD_PARTY_NOTICES.txt /home/user/stp-out
cp -r /tmp/stp-dist /home/user/stp-out
find /home/user/stp-out -type f | xargs ls -la
