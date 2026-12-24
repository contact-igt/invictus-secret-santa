// Local stand-in for Upstash: a private redis-server behind the same REST API the site uses in production.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { connect } from "node:net";
import { mkdirSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

function parse(buf, at = 0) {
  const end = buf.indexOf("\r\n", at);
  if (end < 0) return null;
  const line = buf.toString("utf8", at + 1, end);
  const next = end + 2;
  switch (String.fromCharCode(buf[at])) {
    case "+": return [line, next];
    case "-": return [{ error: line }, next];
    case ":": return [Number(line), next];
    case "$": {
      const n = Number(line);
      if (n < 0) return [null, next];
      return buf.length < next + n + 2 ? null : [buf.toString("utf8", next, next + n), next + n + 2];
    }
    case "*": {
      if (Number(line) < 0) return [null, next];
      const out = [];
      let pos = next;
      for (let i = 0; i < Number(line); i++) {
        const r = parse(buf, pos);
        if (!r) return null;
        out.push(r[0]);
        pos = r[1];
      }
      return [out, pos];
    }
  }
}

// One short connection per request keeps transactions separate.
function run(port, cmds) {
  return new Promise((resolve, reject) => {
    const sock = connect(port, "127.0.0.1");
    let buf = Buffer.alloc(0);
    const replies = [];
    sock.on("error", reject);
    sock.on("connect", () => {
      for (const cmd of cmds)
        sock.write(`*${cmd.length}\r\n` + cmd.map((a) => `$${Buffer.byteLength(String(a))}\r\n${a}\r\n`).join(""));
    });
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (let r; buf.length && (r = parse(buf)); buf = buf.subarray(r[1])) replies.push(r[0]);
      if (replies.length === cmds.length) { sock.end(); resolve(replies); }
    });
  });
}
const wrap = (r) => (r?.error ? r : { result: r });

export async function startShim({ redisPort, restPort, token, dir }) {
  const args = ["--port", redisPort, "--bind", "127.0.0.1", "--daemonize", "no"];
  if (dir) mkdirSync(dir, { recursive: true });
  // Paths may hold spaces, so the data folder is the working directory, not an argument.
  args.push(...(dir ? ["--appendonly", "yes"] : ["--save", "", "--appendonly", "no"]));
  const redis = spawn("redis-server", args.map(String), { cwd: dir, stdio: "ignore" });
  for (let i = 0; ; i++) {
    try { await run(redisPort, [["PING"]]); break; }
    catch (e) { if (i > 50) throw e; await sleep(100); }
  }
  const server = createServer(async (req, res) => {
    const send = (code, body) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (req.headers.authorization !== `Bearer ${token}`) return send(401, { error: "Unauthorized" });
    let text = "";
    for await (const c of req) text += c;
    const body = JSON.parse(text);
    if (req.url === "/multi-exec") {
      const replies = await run(redisPort, [["MULTI"], ...body, ["EXEC"]]);
      return send(200, replies.at(-1).map(wrap));
    }
    const r = wrap((await run(redisPort, [body]))[0]);
    send(r.error ? 400 : 200, r);
  }).listen(restPort, "127.0.0.1");
  return { run: (...cmd) => run(redisPort, [cmd]).then((r) => r[0]), stop: () => { server.close(); redis.kill(); } };
}
