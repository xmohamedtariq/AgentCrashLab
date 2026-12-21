import http from "node:http";
import net from "node:net";
import { resolve4 } from "node:dns/promises";
import ipaddr from "ipaddr.js";

export function target(value) {
  if (typeof value !== "string" || value.length > 1024) throw Error("address");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.port ||
    url.hostname.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
      url.hostname,
    ) ||
    /\.(local|internal|localhost|home\.arpa)$/.test(url.hostname)
  )
    throw Error("address");
  return url;
}
export function pinned(ips) {
  if (
    !ips.length ||
    ips.some(
      (ip) =>
        !net.isIPv4(ip) ||
        ipaddr.parse(ip).range() !== "unicast" ||
        ip === "168.63.129.16" ||
        ip.startsWith("192.0.0."),
    )
  )
    throw Error("address");
  return ips[0];
}
// TLS terminates at the selected host. No general-purpose forwarder is exposed.
export async function tunnel(host, signal) {
  const ip = pinned(await resolve4(host + "."));
  signal.throwIfAborted();
  let total = 0,
    count = 0;
  const sockets = new Set();
  const proxy = http.createServer((req, res) => {
    res.writeHead(403);
    res.end();
  });
  const close = () => {
    proxy.close();
    for (const socket of sockets) socket.destroy();
  };
  proxy.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    if (sockets.size > 32 || ++count > 300) socket.destroy();
  });
  proxy.on("connect", (req, socket, head) => {
    if (req.url !== host + ":443" || signal.aborted || total > 48 * 1024 * 1024)
      return socket.destroy();
    const upstream = net.createConnection({ host: ip, port: 443, family: 4 });
    socket.on("close", () => upstream.destroy());
    upstream.on("error", () => socket.destroy());
    upstream.on("close", () => socket.destroy());
    upstream.setTimeout(105000, () => upstream.destroy());
    upstream.on("connect", () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      const measure = (chunk) => {
        total += chunk.length;
        if (total > 48 * 1024 * 1024) close();
      };
      upstream.on("data", measure);
      socket.on("data", measure);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
  });
  await new Promise((resolve, reject) =>
    proxy.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  if (signal.aborted) {
    close();
    signal.throwIfAborted();
  }
  signal.addEventListener("abort", close, { once: true });
  return { server: "http://127.0.0.1:" + proxy.address().port, close };
}
