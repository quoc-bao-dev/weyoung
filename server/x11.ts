// Đưa cửa sổ của một browser lên trước trên màn hình ảo, để "Xem" thấy ngay đúng browser.
// Nói chuyện thẳng với X server qua socket, không cần cài xdotool hay wmctrl.
// Màn hình ảo cho phép user đang chạy backend kết nối mà không cần cookie (xhost +si:localuser).
import net from 'node:net';

class Connection {
  private buffer = Buffer.alloc(0);
  private waiting: { size: number; resolve: (data: Buffer) => void } | undefined;
  private failure: Error | undefined;

  private socket: net.Socket;

  constructor(socket: net.Socket) {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.flush();
    });
    socket.on('error', (error) => this.fail(error));
    socket.on('close', () => this.fail(new Error('X server đóng kết nối')));
  }

  private fail(error: Error) {
    this.failure ??= error;
    this.flush();
  }

  private flush() {
    const want = this.waiting;
    if (!want) return;
    if (this.buffer.length >= want.size) {
      this.waiting = undefined;
      const data = this.buffer.subarray(0, want.size);
      this.buffer = this.buffer.subarray(want.size);
      want.resolve(data);
    } else if (this.failure) {
      this.waiting = undefined;
      want.resolve(Buffer.alloc(0));
    }
  }

  read(size: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      this.waiting = {
        size,
        resolve: (data) => (data.length === size ? resolve(data) : reject(this.failure ?? new Error('Hết dữ liệu'))),
      };
      this.flush();
    });
  }

  write(data: Buffer) {
    this.socket.write(data);
  }

  // Đọc một gói trả lời 32 byte kèm phần dữ liệu thêm. Bỏ qua sự kiện, báo lỗi nếu X server từ chối.
  async reply(): Promise<Buffer> {
    for (;;) {
      const head = await this.read(32);
      if (head[0] === 0) throw new Error(`X server báo lỗi ${head[1]} cho lệnh ${head[10]}`);
      if (head[0] !== 1) continue;
      const extra = head.readUInt32LE(4) * 4;
      return extra ? Buffer.concat([head, await this.read(extra)]) : head;
    }
  }
}

function request(opcode: number, data: number, body: Buffer): Buffer {
  const head = Buffer.alloc(4);
  head[0] = opcode;
  head[1] = data;
  head.writeUInt16LE((4 + body.length) / 4, 2);
  return Buffer.concat([head, body]);
}

function words(...values: number[]): Buffer {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => out.writeUInt32LE(v >>> 0, i * 4));
  return out;
}

async function open(display: string): Promise<{ conn: Connection; root: number; socket: net.Socket }> {
  const number = /^:(\d+)$/.exec(display)?.[1];
  if (!number) throw new Error(`Màn hình không hợp lệ: ${display}`);
  const socket = net.connect(`/tmp/.X11-unix/X${number}`);
  const conn = new Connection(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  // Bắt tay: thứ tự byte nhỏ trước, X11 bản 11.0, không gửi cookie.
  conn.write(Buffer.from([0x6c, 0, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
  const head = await conn.read(8);
  const rest = await conn.read(head.readUInt16LE(6) * 4);
  if (head[0] !== 1) throw new Error(`X server không cho kết nối: ${rest.subarray(0, head[1]).toString()}`);
  const vendorLength = rest.readUInt16LE(16);
  const formats = rest[21]!;
  const screenStart = 32 + Math.ceil(vendorLength / 4) * 4 + formats * 8;
  return { conn, root: rest.readUInt32LE(screenStart), socket };
}

async function atom(conn: Connection, name: string): Promise<number> {
  const bytes = Buffer.from(name, 'latin1');
  const body = Buffer.alloc(4 + Math.ceil(bytes.length / 4) * 4);
  body.writeUInt16LE(bytes.length, 0);
  bytes.copy(body, 4);
  conn.write(request(16, 0, body));
  return (await conn.reply()).readUInt32LE(8);
}

async function cardinals(conn: Connection, window: number, property: number): Promise<number[]> {
  conn.write(request(20, 0, words(window, property, 0, 0, 1024)));
  const reply = await conn.reply();
  if (reply[1] !== 32) return [];
  const count = reply.readUInt32LE(16);
  return Array.from({ length: count }, (_, i) => reply.readUInt32LE(32 + i * 4));
}

// Trả về số cửa sổ đã đưa lên. 0 là không tìm thấy cửa sổ nào của tiến trình này.
export async function raiseWindowsOf(display: string, pid: number): Promise<number> {
  const { conn, root, socket } = await open(display);
  try {
    const [clientList, wmPid, activeWindow] = [
      await atom(conn, '_NET_CLIENT_LIST'),
      await atom(conn, '_NET_WM_PID'),
      await atom(conn, '_NET_ACTIVE_WINDOW'),
    ];
    const windows: number[] = [];
    for (const window of await cardinals(conn, root, clientList)) {
      if ((await cardinals(conn, window, wmPid))[0] === pid) windows.push(window);
    }
    for (const window of windows) {
      // Sự kiện ClientMessage gửi cho trình quản lý cửa sổ: nguồn 2 là "người dùng bấm", tự bỏ thu nhỏ.
      const event = Buffer.alloc(32);
      event[0] = 33;
      event[1] = 32;
      event.writeUInt32LE(window, 4);
      event.writeUInt32LE(activeWindow, 8);
      event.writeUInt32LE(2, 12);
      // SubstructureNotify | SubstructureRedirect
      conn.write(request(25, 0, Buffer.concat([words(root, 0x180000), event])));
    }
    // Lệnh không có trả lời, hỏi thêm một câu để chắc các lệnh trước đã tới nơi.
    await atom(conn, '_NET_ACTIVE_WINDOW');
    return windows.length;
  } finally {
    socket.destroy();
  }
}
