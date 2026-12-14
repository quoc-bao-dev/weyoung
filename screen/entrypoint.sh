#!/usr/bin/env bash
set -euo pipefail

# Lần chạy trước bị tắt đột ngột sẽ để lại các file này.
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99

[[ -n "$VNC_PASSWORD" ]] || { echo "Thiếu VNC_PASSWORD, chạy npm run setup" >&2; exit 1; }
printf '%s' "$VNC_PASSWORD" | vncpasswd -f > /tmp/vncpasswd
chmod 600 /tmp/vncpasswd

Xtigervnc :99 -geometry 1600x900 -depth 24 -nolisten tcp -localhost -rfbport 5999 \
  -SecurityTypes VncAuth -PasswordFile /tmp/vncpasswd -AlwaysShared \
  -extension MIT-SHM &

until xdpyinfo -display :99 >/dev/null 2>&1; do sleep 0.2; done

# Chỉ user đang chạy backend trên máy thật được vẽ lên màn hình này.
xhost "+si:localuser:#$(id -u)"

openbox &
tint2 -c /tint2rc &
websockify --web=/usr/share/novnc 6080 localhost:5999 &

# Một tiến trình chết thì cho container dừng để Docker khởi động lại.
wait -n
exit 1
