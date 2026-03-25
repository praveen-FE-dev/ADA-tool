#!/bin/bash
# Launches Chrome with remote debugging enabled on port 9222
# Run this ONCE at the start of your session, then browse normally

echo "🚀 Launching Chrome with remote debugging on port 9222..."
echo "   Navigate to any page, then run: node /Users/PM0/ada-tool/scan.js"
echo ""

/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --no-first-run \
  --no-default-browser-check \
  --user-data-dir=/tmp/ada-chrome-profile \
  "$@" &

sleep 2
echo "✅ Chrome is ready. Browse as normal, then run the scanner."
