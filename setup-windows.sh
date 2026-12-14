#!/usr/bin/env bash
# Cài toàn bộ môi trường chạy dự án trên Windows, bên trong WSL2 (Ubuntu).
# Dự án chỉ chạy trên Linux (đọc /proc, SingletonLock, X11), nên trên Windows phải chạy trong WSL2.
#
# Chạy trong terminal Ubuntu (WSL), từ thư mục dự án:
#   bash setup-windows.sh           # cài và kiểm tra
#   bash setup-windows.sh --start   # cài xong thì chạy luôn
#
# Chạy lại bao nhiêu lần cũng được: bước nào đã có thì bỏ qua.

set -euo pipefail

NODE_MAJOR=24
NODE_MIN="24.5.0"
FP_CHROME="$HOME/.local/share/fingerprint-chromium/current/chrome"
START_AFTER=0
[[ "${1:-}" == "--start" ]] && START_AFTER=1

# ---------- Hiển thị ----------
if [[ -t 1 ]]; then
  B=$'\e[1m'; G=$'\e[32m'; Y=$'\e[33m'; R=$'\e[31m'; C=$'\e[36m'; N=$'\e[0m'
else
  B=''; G=''; Y=''; R=''; C=''; N=''
fi
STEP=0
step() { STEP=$((STEP + 1)); echo; echo "${B}${C}[$STEP] $*${N}"; }
ok()   { echo "  ${G}✔${N} $*"; }
warn() { echo "  ${Y}!${N} $*"; }
info() { echo "    $*"; }
die()  { echo; echo "${R}${B}✘ $*${N}" >&2; exit 1; }

trap 'echo; echo "${R}Lỗi ở dòng $LINENO: $BASH_COMMAND${N}" >&2; echo "Sửa theo thông báo trên rồi chạy lại: bash setup-windows.sh" >&2' ERR

cd "$(dirname "$(readlink -f "$0")")"
PROJECT_DIR="$PWD"

version_ge() { [[ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" == "$2" ]]; }
have() { command -v "$1" >/dev/null 2>&1; }

APT_UPDATED=0
apt_install() {
  if [[ $APT_UPDATED -eq 0 ]]; then
    sudo apt-get update -qq
    APT_UPDATED=1
  fi
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null
}

# ---------- 1. Kiểm tra môi trường ----------
step "Kiểm tra máy"

[[ "$(uname -s)" == "Linux" ]] || die "Script này phải chạy trong WSL (Ubuntu), không chạy trong Git Bash hay PowerShell.
  Xem mục 1 trong HUONG-DAN-WINDOWS.md để cài WSL."

if grep -qi microsoft /proc/version 2>/dev/null; then
  ok "Đang chạy trong WSL"
  IS_WSL=1
else
  warn "Không phải WSL, coi như máy Linux thường"
  IS_WSL=0
fi

[[ $EUID -ne 0 ]] || die "Đừng chạy bằng root hay sudo. Chạy bằng tài khoản thường: bash setup-windows.sh
  Script sẽ tự hỏi mật khẩu sudo khi cần."

have apt-get || die "Cần Ubuntu hoặc Debian (có apt-get). Khi cài WSL hãy chọn Ubuntu."
[[ "$(uname -m)" == "x86_64" ]] || die "Fingerprint-Chromium chỉ có bản x86_64, máy này là $(uname -m)."

if [[ "$PROJECT_DIR" == /mnt/* ]]; then
  die "Dự án đang nằm trên ổ Windows ($PROJECT_DIR).
  Ở đó WSL chạy rất chậm và không giữ được quyền file, browser profile dễ hỏng.
  Chép dự án vào trong Ubuntu rồi chạy lại:
    cp -r \"$PROJECT_DIR\" ~/monitor-project
    cd ~/monitor-project && bash setup-windows.sh"
fi
ok "Thư mục dự án: $PROJECT_DIR"

. /etc/os-release
ok "Hệ điều hành: $PRETTY_NAME"

mem_gb=$(awk '/MemTotal/ {printf "%.0f", $2/1024/1024}' /proc/meminfo)
if (( mem_gb < 4 )); then
  warn "WSL chỉ có ${mem_gb} GB RAM. Mỗi browser cần 300-500 MB, xem mục RAM trong hướng dẫn."
else
  ok "RAM cho WSL: ${mem_gb} GB"
fi

# ---------- 2. Quyền sudo ----------
step "Xin quyền sudo (nhập mật khẩu Ubuntu của bạn, gõ không hiện chữ là bình thường)"
sudo -v || die "Không có quyền sudo. Tài khoản Ubuntu tạo lúc cài WSL mặc định có sudo,
  nếu quên mật khẩu xem mục Lỗi thường gặp trong HUONG-DAN-WINDOWS.md."
# Giữ sudo trong lúc cài, khỏi hỏi lại mật khẩu.
( while true; do sudo -n true; sleep 50; kill -0 "$$" 2>/dev/null || exit; done ) 2>/dev/null &
SUDO_KEEPALIVE=$!
trap 'kill $SUDO_KEEPALIVE 2>/dev/null || true' EXIT
ok "Đã có quyền sudo"

# ---------- 3. systemd (để Docker tự bật cùng WSL) ----------
if [[ $IS_WSL -eq 1 ]]; then
  step "Kiểm tra systemd trong WSL"
  if [[ "$(ps -p 1 -o comm= 2>/dev/null)" == "systemd" ]]; then
    ok "systemd đang chạy"
  else
    if ! grep -q '^systemd *= *true' /etc/wsl.conf 2>/dev/null; then
      printf '\n[boot]\nsystemd=true\n' | sudo tee -a /etc/wsl.conf >/dev/null
      ok "Đã bật systemd trong /etc/wsl.conf"
    fi
    die "Cần khởi động lại WSL để systemd có hiệu lực. Làm như sau:
  1. Mở PowerShell trên Windows, chạy:   wsl --shutdown
  2. Mở lại Ubuntu, chạy tiếp:           cd $PROJECT_DIR && bash setup-windows.sh"
  fi
fi

# ---------- 4. Gói hệ thống ----------
step "Gói hệ thống cơ bản"
pkgs=(curl ca-certificates gnupg xz-utils python3 fonts-noto-core fonts-noto-color-emoji)
missing=()
for p in "${pkgs[@]}"; do dpkg -s "$p" >/dev/null 2>&1 || missing+=("$p"); done
if (( ${#missing[@]} )); then
  info "Cài: ${missing[*]}"
  apt_install "${missing[@]}"
fi
ok "Đủ gói cơ bản"

# ---------- 5. Node.js ----------
step "Node.js >= $NODE_MIN"
node_ver=""
have node && node_ver="$(node -v | sed 's/^v//')"
if [[ -n "$node_ver" ]] && version_ge "$node_ver" "$NODE_MIN"; then
  ok "Đã có Node $node_ver"
else
  [[ -n "$node_ver" ]] && warn "Node $node_ver cũ quá, cài Node $NODE_MAJOR"
  if have node && [[ "$(command -v node)" == "$HOME"/* ]]; then
    die "Node đang cài bằng nvm/fnm ($(command -v node)). Chạy: nvm install $NODE_MAJOR && nvm alias default $NODE_MAJOR
  rồi chạy lại script."
  fi
  info "Cài Node $NODE_MAJOR từ NodeSource..."
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | sudo -E bash - >/dev/null
  APT_UPDATED=1
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs >/dev/null
  hash -r
  node_ver="$(node -v | sed 's/^v//')"
  version_ge "$node_ver" "$NODE_MIN" || die "Cài xong vẫn là Node $node_ver, cần >= $NODE_MIN"
  ok "Đã cài Node $node_ver"
fi

# ---------- 6. Docker (chạy MongoDB) ----------
step "Docker và Docker Compose"
DOCKER=(docker)
if have docker && docker info >/dev/null 2>&1; then
  ok "Docker đang chạy"
else
  if ! have docker; then
    info "Chưa có Docker, cài Docker Engine trong Ubuntu..."
    apt_install docker.io
    if apt-cache show docker-compose-v2 >/dev/null 2>&1; then
      apt_install docker-compose-v2
    else
      apt_install docker-compose-plugin || die "Không cài được Docker Compose. Cài Docker Desktop (xem hướng dẫn) rồi chạy lại."
    fi
    ok "Đã cài Docker"
  fi
  if ! sudo docker info >/dev/null 2>&1; then
    info "Bật dịch vụ Docker..."
    sudo systemctl enable --now docker >/dev/null 2>&1 || sudo service docker start >/dev/null
    for _ in $(seq 1 20); do sudo docker info >/dev/null 2>&1 && break; sleep 1; done
    sudo docker info >/dev/null 2>&1 || die "Docker không bật được. Xem: sudo journalctl -u docker"
  fi
  if ! docker info >/dev/null 2>&1; then
    # Chưa nằm trong nhóm docker: thêm vào, lần này tạm dùng sudo.
    if ! id -nG "$USER" | grep -qw docker; then
      sudo usermod -aG docker "$USER"
      warn "Đã thêm $USER vào nhóm docker. Mở lại terminal Ubuntu thì không cần sudo nữa."
    fi
    DOCKER=(sudo docker)
  fi
  ok "Docker đang chạy"
fi
"${DOCKER[@]}" compose version >/dev/null 2>&1 || die "Thiếu lệnh 'docker compose'. Cài gói docker-compose-v2 hoặc dùng Docker Desktop."
ok "$("${DOCKER[@]}" compose version | head -n1)"

# ---------- 7. Google Chrome (kéo theo thư viện mà Fingerprint-Chromium cần) ----------
step "Google Chrome"
if have google-chrome; then
  ok "Đã có $(google-chrome --version 2>/dev/null)"
else
  info "Tải và cài Google Chrome..."
  tmpdeb="$(mktemp -d)"
  curl -fsSL -o "$tmpdeb/chrome.deb" https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  APT_UPDATED=0
  apt_install "$tmpdeb/chrome.deb"
  rm -rf "$tmpdeb"
  ok "Đã cài $(google-chrome --version 2>/dev/null)"
fi

# ---------- 8. Fingerprint-Chromium ----------
step "Fingerprint-Chromium (trình duyệt mặc định của browser mới)"
if [[ -x "$FP_CHROME" ]] && "$FP_CHROME" --version >/dev/null 2>&1; then
  ok "Đã có $("$FP_CHROME" --version)"
else
  bash scripts/install-fingerprint-chromium.sh
  if ! "$FP_CHROME" --version >/dev/null 2>&1; then
    warn "Fingerprint-Chromium không chạy được, thiếu thư viện:"
    ldd "$FP_CHROME" | grep 'not found' || true
    die "Cài các thư viện trên bằng sudo apt install rồi chạy lại."
  fi
  ok "Đã cài $("$FP_CHROME" --version)"
fi

# Ubuntu 23.10+ chặn sandbox của Chromium cài ngoài gói, cần quy tắc AppArmor.
if [[ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" == "1" ]]; then
  if [[ -f /etc/apparmor.d/fingerprint-chromium ]]; then
    ok "Đã có quy tắc AppArmor cho sandbox"
  else
    sudo bash scripts/allow-fingerprint-chromium.sh
    ok "Đã cho phép sandbox qua AppArmor"
  fi
else
  ok "Không cần quy tắc AppArmor"
fi

# ---------- 9. File .env ----------
step "File cấu hình .env"
if [[ -f .env ]]; then
  ok ".env đã có, giữ nguyên (SECRET_KEY trong đó dùng để giải mã mật khẩu đã lưu)"
else
  node scripts/setup.ts
  ok "Đã tạo .env với khóa ngẫu nhiên. Hãy sao lưu file này."
fi
# .env chép từ máy khác có thể mang uid khác, màn hình ảo sẽ không ghi được socket.
want_user="$(id -u):$(id -g)"
if grep -q '^SCREEN_USER=' .env && ! grep -q "^SCREEN_USER=$want_user\$" .env; then
  sed -i "s/^SCREEN_USER=.*/SCREEN_USER=$want_user/" .env
  ok "Đã sửa SCREEN_USER=$want_user cho đúng máy này"
fi
chmod 600 .env

# ---------- 10. Thư viện npm ----------
step "Thư viện npm"
if [[ -f node_modules/.package-lock.json && node_modules/.package-lock.json -nt package-lock.json ]] \
   && [[ -e node_modules/.bin/vite ]]; then
  ok "node_modules đã đủ"
else
  info "npm ci (lần đầu mất vài phút)..."
  npm ci --no-audit --no-fund --loglevel=error
  ok "Đã cài thư viện"
fi

# ---------- 11. MongoDB và màn hình ----------
step "MongoDB (Docker)"
if [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
  ok "Có màn hình (WSLg, DISPLAY=${DISPLAY:-$WAYLAND_DISPLAY}): browser sẽ hiện thẳng trên Windows, không cần màn hình ảo"
  services=(mongo)
else
  warn "Không có WSLg/DISPLAY (Windows 10 cũ?), bật thêm màn hình ảo xem qua http://localhost:6080"
  services=(mongo screen)
fi
info "Bật ${services[*]}..."
"${DOCKER[@]}" compose up -d --build --wait "${services[@]}"
ok "MongoDB chạy ở 127.0.0.1:27017"

# ---------- 12. Build giao diện ----------
step "Build giao diện web"
npm run build --silent >/dev/null
ok "Đã build web/dist"

# ---------- Xong ----------
port="$(grep -E '^PORT=' .env | cut -d= -f2)"; port="${port:-4000}"
echo
echo "${G}${B}══════════════════════════════════════════════${N}"
echo "${G}${B}  Cài đặt xong!${N}"
echo "${G}${B}══════════════════════════════════════════════${N}"
echo "  Chạy dự án:   cd $PROJECT_DIR && npm start"
echo "  Mở trên Windows: http://localhost:$port"
[[ " ${services[*]} " == *" screen "* ]] && echo "  Màn hình ảo:  http://localhost:6080"
echo "  Sao lưu:      .env, data/profiles và MongoDB (xem hướng dẫn)"
if [[ "${DOCKER[*]}" == "sudo docker" ]]; then
  echo "  ${Y}Mở lại terminal Ubuntu để dùng docker không cần sudo.${N}"
fi
echo

if [[ $START_AFTER -eq 1 ]]; then
  kill $SUDO_KEEPALIVE 2>/dev/null || true
  exec npm run serve
fi
