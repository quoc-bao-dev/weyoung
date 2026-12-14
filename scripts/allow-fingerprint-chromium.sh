#!/usr/bin/env bash
# Ubuntu 23.10 trở lên chặn sandbox của Chromium cài ngoài gói chính thức.
# Quy tắc này cho Fingerprint-Chromium dùng sandbox, giống quy tắc /etc/apparmor.d/chrome của Google Chrome.
# Chạy bằng: sudo bash scripts/allow-fingerprint-chromium.sh
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Cần chạy bằng sudo" >&2; exit 1; }
owner="${SUDO_USER:?Chạy bằng sudo từ tài khoản dùng trình duyệt}"
home="$(getent passwd "$owner" | cut -d: -f6)"

cat > /etc/apparmor.d/fingerprint-chromium <<RULE
abi <abi/4.0>,
include <tunables/global>

profile fingerprint-chromium ${home}/.local/share/fingerprint-chromium/*/chrome flags=(unconfined) {
  userns,

  include if exists <local/fingerprint-chromium>
}
RULE
apparmor_parser -r /etc/apparmor.d/fingerprint-chromium
echo "Đã cho phép sandbox cho ${home}/.local/share/fingerprint-chromium/*/chrome"
