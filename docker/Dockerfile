# Cả hệ thống trong một container: backend + giao diện + Fingerprint-Chromium + Google Chrome + màn hình ảo.
# Backend và browser phải chung container: backend biết browser nào đang mở bằng cách đọc /proc.
FROM node:24-trixie-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates curl python3 xz-utils procps \
      tigervnc-standalone-server tigervnc-tools novnc websockify \
      openbox tint2 x11-utils x11-xserver-utils \
      fonts-dejavu-core fonts-noto-core fonts-noto-color-emoji \
 # Google Chrome: dùng cho browser chọn Chrome, và kéo theo thư viện mà Fingerprint-Chromium cần.
 && curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \
 && apt-get install -y --no-install-recommends /tmp/chrome.deb \
 && rm -f /tmp/chrome.deb \
 && rm -rf /var/lib/apt/lists/* \
 # X server cần thư mục này thuộc root với quyền 1777.
 && mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix \
 && mkdir -p /app/data && chown -R node:node /app

USER node
ENV HOME=/home/node

# Fingerprint-Chromium, tải và so SHA256 như trên máy thật.
ARG FINGERPRINT_CHROMIUM_VERSION=150.0.7871.186
COPY --chown=node:node scripts/install-fingerprint-chromium.sh /tmp/install-fingerprint-chromium.sh
RUN bash /tmp/install-fingerprint-chromium.sh "$FINGERPRINT_CHROMIUM_VERSION" | tail -n 2
ENV FINGERPRINT_CHROMIUM_PATH=/home/node/.local/share/fingerprint-chromium/current/chrome

WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error

COPY --chown=node:node . .
RUN npm run build --silent \
 && npm prune --omit=dev --no-audit --no-fund --loglevel=error \
 # .env nằm trong volume dữ liệu để giữ SECRET_KEY qua các lần build lại image.
 && ln -sfn data/.env /app/.env

# Trong container phải nghe mọi địa chỉ để Docker chuyển cổng vào được.
# Ngoài máy, cổng vẫn chỉ mở ở 127.0.0.1 (xem docker-compose.yml).
ENV HOST=0.0.0.0 \
    MONGO_URL=mongodb://mongo:27017/browser_manager

EXPOSE 4000 6080
VOLUME /app/data
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
  CMD curl -fsS -o /dev/null http://127.0.0.1:4000/ || exit 1
ENTRYPOINT ["bash", "/app/docker/entrypoint.sh"]
