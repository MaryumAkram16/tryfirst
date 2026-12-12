// Parse `strace -f -qq -yy -s N -e trace=%file,%network,%process,write,writev,sendto` output.
import type { Trace } from "./types";

// strace prints strings C-escaped. Decode escapes to raw characters (latin1).
export function unescapeC(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|[0-7]{1,3}|[nrtvf\\"])/g, (_, e: string) => {
    if (e[0] === "x") return String.fromCharCode(parseInt(e.slice(1), 16));
    if (/^[0-7]/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return ({ n: "\n", r: "\r", t: "\t", v: "\v", f: "\f", "\\": "\\", '"': '"' } as Record<string, string>)[e];
  });
}

// A DNS query packet carried in a send: header (12 bytes) then length-prefixed labels.
export function dnsNameFromPacket(raw: string): string | null {
  if (raw.length < 17) return null;
  let off = 12;
  const labels: string[] = [];
  while (off < raw.length) {
    const len = raw.charCodeAt(off);
    if (len === 0) break;
    if (len > 63 || off + 1 + len > raw.length) return null;
    labels.push(raw.slice(off + 1, off + 1 + len));
    off += 1 + len;
  }
  if (!labels.length || !labels.every((l) => /^[A-Za-z0-9_-]+$/.test(l))) return null;
  return labels.join(".");
}

const FILE_SYSCALLS = /^(open|openat|openat2|creat|unlink|unlinkat|rename|renameat2?|mkdir|mkdirat|rmdir|symlink|symlinkat|link|linkat|chmod|fchmodat|truncate|stat|lstat|newfstatat|statx|access|faccessat2?|readlink|readlinkat|execve)$/;
const WRITE_FLAGS = /O_WRONLY|O_RDWR|O_CREAT|O_TRUNC|O_APPEND/;

export function parseStrace(text: string): Trace {
  const t: Trace = { files: [], procs: [], net: [], dns: [], sends: [], lines: 0 };
  const lines = text.split("\n");
  for (const line of lines) {
    if (!line) continue;
    t.lines++;
    const m = /^(\d+)\s+([a-z0-9_]+)\((.*)\)\s+=\s+(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    const sc = m[2];
    const args = m[3];
    const result = m[4];

    if (sc === "execve") {
      const pm = /^"((?:[^"\\]|\\.)*)",\s*\[(.*?)\](?:\.\.\.)?,/.exec(args);
      if (pm && !result.startsWith("-1")) {
        const argv = [...pm[2].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => unescapeC(x[1]));
        t.procs.push({ pid, path: unescapeC(pm[1]), argv, line });
      }
    }
    if (FILE_SYSCALLS.test(sc)) {
      // The first quoted string is the path (after an optional dirfd like AT_FDCWD or 3</dir>).
      const pm = /"((?:[^"\\]|\\.)*)"/.exec(args);
      if (pm) {
        const p = unescapeC(pm[1]);
        const write = /^(creat|unlink|unlinkat|rename|renameat2?|mkdir|mkdirat|rmdir|symlink|symlinkat|link|linkat|chmod|fchmodat|truncate)$/.test(sc) || (/^open/.test(sc) && WRITE_FLAGS.test(args));
        t.files.push({ pid, syscall: sc, path: p, write, result, line });
      }
      continue;
    }
    if (sc === "connect") {
      const v4 = /sa_family=AF_INET, sin_port=htons\((\d+)\), sin_addr=inet_addr\("([\d.]+)"\)/.exec(args);
      const v6 = /sa_family=AF_INET6, sin6_port=htons\((\d+)\),.*?inet_pton\(AF_INET6, "([^"]+)"/.exec(args);
      const hit = v4 ?? v6;
      if (hit) t.net.push({ pid, syscall: sc, family: v4 ? "inet" : "inet6", address: hit[2], port: Number(hit[1]), result, line });
      continue;
    }
    if (/^(write|writev|sendto|sendmsg|sendmmsg)$/.test(sc)) {
      const sm = /^\d+<(TCP|UDP|TCPv6|UDPv6):\[([^\]]*)\]>/.exec(args);
      if (!sm) continue; // only network sockets; pipes and files are not requests
      const strings = [...args.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => unescapeC(x[1]));
      for (const raw of strings) {
        const isDns = /:53\b|->[^\]]*:53$/.test(sm[2]) || sm[1].startsWith("UDP");
        const name = isDns ? dnsNameFromPacket(raw) : null;
        if (name) t.dns.push({ pid, name, line });
      }
      t.sends.push({ pid, syscall: sc, socket: `${sm[1]}:${sm[2]}`, data: strings.join(""), line });
    }
  }
  return t;
}
