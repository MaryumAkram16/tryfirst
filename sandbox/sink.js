#!/usr/bin/env node
// TryFirst fake network. Runs as root inside the sandbox. The firewall redirects the
// probe user's DNS (udp/53) here on port 5353 and every TCP connection on port 9999.
// DNS: every A query gets 198.18.0.1 (benchmark range, RFC 2544); AAAA gets no answer.
// TCP: records the first 16 KiB of each connection; answers an HTTP 200 so clients go on.
// Nothing ever leaves the box. Log: JSON lines to argv[2].
"use strict";
const dgram = require("dgram");
const net = require("net");
const fs = require("fs");
const LOG = process.argv[2];
const log = (o) => fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), ...o }) + "\n");

function qname(msg, off) {
  const labels = [];
  while (off < msg.length && msg[off] !== 0 && labels.length < 64) {
    const len = msg[off];
    if (len > 63) return null;
    labels.push(msg.slice(off + 1, off + 1 + len).toString("latin1"));
    off += len + 1;
  }
  return { name: labels.join("."), end: off + 1 };
}
const udp = dgram.createSocket("udp4");
udp.on("message", (msg, rinfo) => {
  if (msg.length < 12) return;
  const q = qname(msg, 12);
  if (!q) return;
  const qtype = msg.readUInt16BE(q.end);
  log({ kind: "dns", name: q.name, qtype });
  const question = msg.slice(12, q.end + 4);
  const header = Buffer.alloc(12);
  msg.copy(header, 0, 0, 2); // id
  header.writeUInt16BE(0x8180, 2); // response, recursion available, no error
  header.writeUInt16BE(1, 4); // qdcount
  let answer = Buffer.alloc(0);
  if (qtype === 1) {
    header.writeUInt16BE(1, 6); // ancount
    answer = Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 30, 0, 4, 198, 18, 0, 1]);
  }
  udp.send(Buffer.concat([header, question, answer]), rinfo.port, rinfo.address);
});
udp.bind(5353, "127.0.0.1");

net.createServer((sock) => {
  const chunks = [];
  let size = 0, logged = false;
  const flush = () => {
    if (logged) return; logged = true;
    const data = Buffer.concat(chunks);
    log({ kind: "tcp", from_port: sock.remotePort, bytes: size, data_b64: data.toString("base64") });
  };
  sock.on("data", (d) => {
    if (size < 16384) chunks.push(d.slice(0, 16384 - size));
    size += d.length;
    const s = Buffer.concat(chunks).toString("latin1");
    if (/^[A-Z]+ \S+ HTTP\/1\.[01]\r\n/.test(s) && s.includes("\r\n\r\n")) {
      const m = /content-length:\s*(\d+)/i.exec(s);
      const bodyLen = s.length - s.indexOf("\r\n\r\n") - 4;
      if (!m || bodyLen >= Number(m[1])) sock.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok");
    }
  });
  sock.on("error", () => {});
  sock.on("close", flush);
  sock.setTimeout(5000, () => sock.destroy());
}).listen(9999, "127.0.0.1");
log({ kind: "sink_ready" });
