FROM debian:13-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      tigervnc-standalone-server tigervnc-tools novnc websockify \
      openbox tint2 x11-utils x11-xserver-utils curl fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
COPY entrypoint.sh tint2rc /
ENV HOME=/tmp DISPLAY=:99
ENTRYPOINT ["bash", "/entrypoint.sh"]
