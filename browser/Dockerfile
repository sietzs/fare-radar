# Real (headed) Chromium on a virtual display, streamed to the web app through noVNC.
# The user drives it; the backend only navigates it and reads the visible page over CDP.
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium xvfb x11vnc novnc websockify socat fonts-noto-cjk fonts-noto-color-emoji ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY start.sh /start.sh
RUN chmod +x /start.sh
ENV DISPLAY=:99 SCREEN=1280x860x24 TZ=Asia/Seoul LANG=ko_KR.UTF-8
EXPOSE 6080 9223
CMD ["/start.sh"]
