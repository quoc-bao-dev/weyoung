export const proxyProtocols = ['http', 'https', 'socks5'] as const;
export type ProxyProtocol = (typeof proxyProtocols)[number];

export interface ProxyLine {
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string;
}

function parseLine(line: string, defaultProtocol: ProxyProtocol): ProxyLine | null {
  const scheme = /^([a-z0-9]+):\/\//i.exec(line);
  const protocol = scheme ? scheme[1]!.toLowerCase() : defaultProtocol;
  if (!proxyProtocols.includes(protocol as ProxyProtocol)) return null;
  const rest = scheme ? line.slice(scheme[0].length).replace(/\/$/, '') : line;

  let address: string;
  let username = '';
  let password = '';
  // Mật khẩu có thể chứa "@", nên dòng mở đầu bằng host:port: thì không tìm "@" nữa.
  const addressFirst = /^[a-z0-9-]+(\.[a-z0-9-]+)+:\d+:/i.test(rest);
  const at = addressFirst ? -1 : rest.lastIndexOf('@');
  if (at >= 0) {
    // user:pass@host:port
    address = rest.slice(at + 1);
    const login = rest.slice(0, at);
    const colon = login.indexOf(':');
    username = colon < 0 ? login : login.slice(0, colon);
    password = colon < 0 ? '' : login.slice(colon + 1);
  } else {
    // host:port hoặc host:port:user:pass
    const parts = rest.split(':');
    address = parts.slice(0, 2).join(':');
    username = parts[2] ?? '';
    password = parts.slice(3).join(':');
    if (parts.length > 2 && !username) return null;
  }

  const match = /^([a-z0-9]([a-z0-9.-]*[a-z0-9])?):(\d{1,5})$/i.exec(address);
  const port = Number(match?.[3]);
  if (!match || port < 1 || port > 65535) return null;
  return {
    protocol: protocol as ProxyProtocol,
    host: match[1]!.toLowerCase(),
    port,
    ...(username && { username }),
    ...(password && { password }),
  };
}

export const proxyKey = (p: ProxyLine) => `${p.protocol}://${p.username ?? ''}@${p.host}:${p.port}`;

export function parseProxies(text: string, defaultProtocol: ProxyProtocol) {
  const byKey = new Map<string, ProxyLine>();
  const invalidLines: number[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const proxy = parseLine(line, defaultProtocol);
    if (proxy) byKey.set(proxyKey(proxy), proxy);
    else invalidLines.push(index + 1);
  });
  return { proxies: [...byKey.values()], invalidLines };
}

// Chia đều: mỗi browser nhận proxy đang ít browser dùng nhất.
export function spreadEvenly(
  targets: readonly string[],
  proxyIds: readonly string[],
  inUse: ReadonlyMap<string, number>,
) {
  const load = new Map(proxyIds.map((id) => [id, inUse.get(id) ?? 0]));
  return targets.map((target) => {
    const proxyId = proxyIds.reduce((best, id) => (load.get(id)! < load.get(best)! ? id : best));
    load.set(proxyId, load.get(proxyId)! + 1);
    return { target, proxyId };
  });
}
