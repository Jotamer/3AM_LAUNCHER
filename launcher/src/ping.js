// Estado de un servidor de Minecraft: el mismo "ping" que hace la lista de servidores del juego.
const net = require("net");
const dns = require("dns").promises;

const varint = (n) => {
  const out = [];
  let v = n >>> 0;
  do { let b = v & 0x7f; v >>>= 7; if (v) b |= 0x80; out.push(b); } while (v);
  return Buffer.from(out);
};
const readVarint = (buf, at) => {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (at + i >= buf.length) return null;
    value |= (buf[at + i] & 0x7f) << (7 * i);
    if (!(buf[at + i] & 0x80)) return { value, next: at + i + 1 };
  }
  throw new Error("Respuesta inválida");
};
const packet = (...parts) => { const body = Buffer.concat(parts); return Buffer.concat([varint(body.length), body]); };

// Dirección "host" o "host:puerto". Sin puerto se mira primero el registro SRV, como hace Minecraft.
async function resolve(address) {
  const [host, port] = String(address).split(":");
  if (port) return { host, target: host, port: Number(port) };
  try {
    const [srv] = await dns.resolveSrv(`_minecraft._tcp.${host}`);
    if (srv) return { host, target: srv.name, port: srv.port };
  } catch {}
  return { host, target: host, port: 25565 };
}

// { online, players, max }. Nunca lanza un error: si no responde, está apagado.
async function ping(address, timeout = 5000) {
  if (!/^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/.test(address || "")) return { online: false };
  const { host, target, port } = await resolve(address);
  if (port < 1 || port > 65535) return { online: false };
  return new Promise((done) => {
    let data = Buffer.alloc(0), socket;
    const finish = (r) => { clearTimeout(timer); socket?.destroy(); done(r); };
    const timer = setTimeout(() => finish({ online: false }), timeout);
    try {
      socket = net.connect(port, target, () => {
        const name = Buffer.from(host), p = Buffer.alloc(2);
        p.writeUInt16BE(port);
        socket.write(Buffer.concat([packet(varint(0), varint(-1), varint(name.length), name, p, varint(1)), packet(varint(0))]));
      });
    } catch { return finish({ online: false }); }
    socket.on("error", () => finish({ online: false }));
    socket.on("close", () => finish({ online: false }));
    socket.on("data", (chunk) => {
      data = Buffer.concat([data, chunk]);
      if (data.length > 1048576) return finish({ online: false });
      try {
        const size = readVarint(data, 0);
        if (!size || data.length < size.next + size.value) return;
        const id = readVarint(data, size.next), len = readVarint(data, id.next);
        const info = JSON.parse(data.subarray(len.next, len.next + len.value).toString("utf8"));
        const max = info.players?.max ?? 0;
        // Algunos hostings gratuitos responden aunque el servidor esté apagado
        if (!max && /offline/i.test(info.version?.name || "")) return finish({ online: false });
        finish({ online: true, players: info.players?.online ?? 0, max });
      } catch { finish({ online: false }); }
    });
  });
}

module.exports = { ping };
