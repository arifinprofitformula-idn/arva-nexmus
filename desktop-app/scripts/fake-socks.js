/** SOCKS5 tiruan untuk uji: menjawab probe IP (port 80), menutup koneksi lain. Tanpa trafik keluar. */
const net = require("net");

function startFakeSocks(fakeIp = "203.0.113.7") {
  const socks = new Set();
  const server = net.createServer((c) => {
    socks.add(c);
    c.on("close", () => socks.delete(c));
    c.on("error", () => {});
    c.once("data", () => {
      c.write(Buffer.from([5, 0]));
      c.once("data", (req) => {
        const port = req.readUInt16BE(req.length - 2);
        c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
        if (port !== 80) return c.end();
        c.once("data", () =>
          c.end(`HTTP/1.1 200 OK\r\nContent-Length: ${fakeIp.length}\r\nConnection: close\r\n\r\n${fakeIp}`)
        );
      });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () =>
      resolve({
        port: server.address().port,
        close: () =>
          new Promise((done) => {
            for (const c of socks) c.destroy();
            server.close(() => done());
          }),
      })
    );
  });
}

module.exports = { startFakeSocks };
