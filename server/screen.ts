// Tìm màn hình để Chrome vẽ cửa sổ: desktop của người dùng nếu có, không thì màn hình ảo trong Docker.
import net from 'node:net';
import { config } from './config.ts';

const VIRTUAL_DISPLAY = ':99';

export interface Screen {
  ready: boolean;
  env: Record<string, string>;
  virtual: boolean;
}

function canConnect(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(socketPath);
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(1000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

export async function findScreen(): Promise<Screen> {
  if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) return { ready: true, env: {}, virtual: false };
  const ready = await canConnect(`/tmp/.X11-unix/X${VIRTUAL_DISPLAY.slice(1)}`);
  return { ready, env: { DISPLAY: VIRTUAL_DISPLAY }, virtual: true };
}

// Mật khẩu nằm sau dấu # nên không bị gửi lên server hay ghi vào log.
export function screenViewUrl(hostname: string): string {
  const options = new URLSearchParams({
    autoconnect: 'true',
    resize: 'remote',
    password: config.vncPassword,
  });
  return `http://${hostname}:${config.screenPort}/vnc.html#${options}`;
}
