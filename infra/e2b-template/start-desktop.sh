#!/usr/bin/env bash
# Boot script executed inside the E2B Desktop Firecracker microVM.
# Always launched with command timeout=0 from the orchestrator when restarted,
# otherwise E2B's 60-second command timeout silently kills background daemons.
set -euo pipefail

export DISPLAY="${DISPLAY:-:0}"
export GTK_MODULES="gail:atk-bridge"
export OOO_FORCE_DESKTOP="gnome"
export QT_LINUX_ACCESSIBILITY_ALWAYS_ON="1"

# Pin resolution to 1280x800 @ 96 DPI (Anthropic computer_toolset_20260801 GA safe)
if command -v xrandr >/dev/null 2>&1; then
  xrandr --fb 1280x800 --dpi 96 || true
fi

# Ensure VS Code accessibility support is enabled if installed
mkdir -p /home/user/.config/Code/User
if [ ! -f /home/user/.config/Code/User/settings.json ]; then
  echo '{"accessibilitySupport": "on"}' > /home/user/.config/Code/User/settings.json
fi

# Start Google Chrome Stable with CDP port 9222 bound strictly to localhost
CHROME_BIN="$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)"
if [ -n "${CHROME_BIN}" ]; then
  nohup "${CHROME_BIN}" \
    --remote-debugging-address=127.0.0.1 \
    --remote-debugging-port=9222 \
    --user-data-dir=/home/user/.chrome-agent \
    --force-renderer-accessibility \
    --disable-webrtc-multiple-routes \
    --enforce-webrtc-ip-permission-check \
    --window-size=1280,800 \
    --no-first-run \
    --no-default-browser-check \
    about:blank >/tmp/chrome-cdp.log 2>&1 &
fi

# Start localhost Unix-socket execution daemon (never exposed externally)
nohup python3 /opt/skydive/daemon.py >/tmp/skydive-daemon.log 2>&1 &
echo "Cloud Skydive sandbox daemon started (socket: /tmp/skydive-daemon.sock)"
