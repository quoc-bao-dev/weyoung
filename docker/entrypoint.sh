#!/usr/bin/env bash
# Bật màn hình ảo, noVNC và backend trong cùng container.
set -euo pipefail
cd /app

# Lần đầu: tạo .env với SECRET_KEY ngẫu nhiên, nằm trong volume /app/data nên còn qua các lần build lại.
if [[ ! -f data/.env ]]; then
  node scripts/setup.ts
  echo "Đã tạo data/.env. Sao lưu file này: mất SECRET_KEY là không đọc lại được mật khẩu đã lưu."
fi

VNC_PASSWORD="${VNC_PASSWORD:-$(sed -n 's/^VNC_PASSWORD=//p' .env)}"
[[ -n "$VNC_PASSWORD" ]] || { echo "Thiếu VNC_PASSWORD trong data/.env" >&2; exit 1; }

# ---------- Màn hình ảo :99 ----------
# Container bị tắt đột ngột sẽ để lại các file này.
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
printf '%s' "$VNC_PASSWORD" | vncpasswd -f > /tmp/vncpasswd
chmod 600 /tmp/vncpasswd

Xtigervnc :99 -geometry "${SCREEN_SIZE:-1600x900}" -depth 24 -nolisten tcp -localhost -rfbport 5999 \
  -SecurityTypes VncAuth -PasswordFile /tmp/vncpasswd -AlwaysShared \
  -extension MIT-SHM &
until xdpyinfo -display :99 >/dev/null 2>&1; do sleep 0.2; done

DISPLAY=:99 openbox &
DISPLAY=:99 tint2 -c /app/screen/tint2rc &
websockify --web=/usr/share/novnc 6080 localhost:5999 >/dev/null 2>&1 &

# ---------- Backend ----------
# Không đặt DISPLAY: backend tự thấy màn hình ảo qua /tmp/.X11-unix/X99 và coi đó là màn hình ảo (có nút Xem màn hình).
node --env-file=.env server/index.ts &
backend=$!

# docker stop: đóng browser bằng SIGINT để Chrome ghi cookie xuống đĩa, rồi mới tắt backend.
stop() {
  echo "Đang đóng các browser..."
  local pids=()
  for lock in data/profiles/*/SingletonLock; do
    [[ -L "$lock" ]] || continue
    local target pid
    target="$(readlink "$lock")"
    pid="${target##*-}"
    [[ "$pid" =~ ^[0-9]+$ ]] && kill -INT "$pid" 2>/dev/null && pids+=("$pid")
  done
  for _ in $(seq 1 100); do
    local alive=0
    for pid in "${pids[@]}"; do kill -0 "$pid" 2>/dev/null && alive=1; done
    (( alive )) || break
    sleep 0.2
  done
  kill -TERM "$backend" 2>/dev/null || true
  wait "$backend" 2>/dev/null || true
  exit 0
}
trap stop TERM INT

# Một tiến trình chết thì cho container dừng để Docker khởi động lại.
wait -n
echo "Một tiến trình đã dừng, khởi động lại container" >&2
exit 1
