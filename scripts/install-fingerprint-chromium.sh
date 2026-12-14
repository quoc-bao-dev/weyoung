#!/usr/bin/env bash
# Tải Fingerprint-Chromium cho Linux x64 vào ~/.local/share/fingerprint-chromium, so mã SHA256 với GitHub.
# Dùng lại để cập nhật: bash scripts/install-fingerprint-chromium.sh 150.0.7871.186
set -euo pipefail
version="${1:-150.0.7871.186}"
name="ungoogled-chromium-${version}-1-x86_64_linux"
root="$HOME/.local/share/fingerprint-chromium"
release="https://api.github.com/repos/adryfish/fingerprint-chromium/releases/tags/${version}"

mkdir -p "$root"
tmp="$(mktemp -d "$root/.download.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

expected="$(curl -fsSL "$release" | python3 -c "
import json, sys
for asset in json.load(sys.stdin)['assets']:
    if asset['name'] == '${name}.tar.xz':
        print((asset.get('digest') or '').removeprefix('sha256:'))")"
[[ "$expected" =~ ^[0-9a-f]{64}$ ]] || { echo "GitHub không có mã SHA256 cho bản $version" >&2; exit 1; }

echo "Đang tải Fingerprint-Chromium $version..."
curl -fL --retry 3 -o "$tmp/browser.tar.xz" \
  "https://github.com/adryfish/fingerprint-chromium/releases/download/${version}/${name}.tar.xz"
echo "$expected  $tmp/browser.tar.xz" | sha256sum -c --quiet
tar -xJf "$tmp/browser.tar.xz" -C "$tmp"
rm -rf "${root:?}/$name"
mv "$tmp/$name" "$root/$name"
ln -sfn "$root/$name" "$root/current"
"$root/current/chrome" --version
echo "Nếu là bản đầu tiên, chạy tiếp: sudo bash scripts/allow-fingerprint-chromium.sh"
