#!/bin/sh
set -e
Xvfb :99 -screen 0 "$SCREEN" -nolisten tcp &
sleep 1
# CDP listens on loopback only; socat exposes it to the compose network (backend), not to the host
chromium --no-sandbox --disable-dev-shm-usage --no-first-run --no-default-browser-check \
  --user-data-dir=/data/profile --lang=ko-KR --window-position=0,0 --window-size=1280,860 \
  --remote-debugging-port=9222 --remote-allow-origins=* --app=about:blank &
socat TCP-LISTEN:9223,fork,reuseaddr TCP:127.0.0.1:9222 &
x11vnc -display :99 -forever -shared -nopw -quiet -rfbport 5900 &
exec websockify --web /usr/share/novnc 6080 localhost:5900
