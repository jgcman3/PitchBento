import { createServer } from "node:http";
import { extname, resolve, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createReadStream,
  mkdirSync,
  statSync,
  existsSync,
  readFileSync,
} from "node:fs";
import { open } from "./lib/store.mjs";
import { queue } from "./lib/queue.mjs";
import { settings } from "./lib/publish.mjs";
if (existsSync(".env")) process.loadEnvFile(".env");
const root = dirname(fileURLToPath(import.meta.url));
const data = resolve(process.env.PITCHBENTO_HOME || root + "/.data");
mkdirSync(data, { recursive: true });
const store = open(data + "/studio.sqlite");
const jobs = queue(store, data, settings(data));
const suggestions = existsSync(data + "/saymyday.json")
  ? JSON.parse(readFileSync(data + "/saymyday.json", "utf8"))
  : [];
async function run() {
  let busy = false;
  try {
    busy = await jobs.tick();
  } catch (e) {
    console.error("작업 확인 실패", e.code);
  }
  setTimeout(run, busy ? 50 : 4000);
}
const port = Number(process.env.PORT || 4327);
const mime = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".mp4": "video/mp4",
  ".svg": "image/svg+xml",
};
if (process.argv.includes("--worker")) {
  console.log("PitchBento worker started");
  run();
} else
  createServer(async (req, res) => {
    const host = req.headers.host;
    const json = (code, data) => {
      res.writeHead(code, {
        "Content-Type": "application/json;charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    if (!["127.0.0.1:" + port, "localhost:" + port].includes(host))
      return json(403, { error: "Local access only" });
    const path = new URL(req.url, "http://" + host).pathname;
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    try {
      if (req.method === "POST") {
        if (
          req.headers.origin !== "http://" + host ||
          req.headers["content-type"] !== "application/json"
        )
          return json(403, { error: "Origin denied" });
        const chunks = [];
        let length = 0;
        for await (const c of req) {
          if ((length += c.length) > 64000)
            return json(413, { error: "Too large" });
          chunks.push(c);
        }
        const p = JSON.parse(Buffer.concat(chunks));
        if (path === "/api/schedule") return json(200, { count: jobs.add(p) });
        if (path === "/api/preview")
          return json(200, { entries: jobs.plan(p) });
        if (path === "/api/cancel") {
          jobs.cancel(p);
          return json(200, { ok: true });
        }
        if (!["/api/project", "/api/piece"].includes(path))
          return json(404, {});
        return json(200, {
          id: path === "/api/project" ? store.project(p) : store.piece(p),
        });
      }
      if (req.method !== "GET" && req.method !== "HEAD") return json(405, {});
      if (path === "/api/workspace")
        return json(200, {
          ...store.read(),
          jobs: jobs.list(),
          connected: jobs.connected(),
        });
      if (path === "/api/topics") {
        const used = new Set(
          jobs
            .list()
            .filter(
              (j) =>
                j.project === "saymyday" &&
                !["cancelled", "failed", "expired"].includes(j.status),
            )
            .map((j) => j.topic),
        );
        const bank = suggestions.filter((t) => !used.has(t));
        const topics = [];
        while (topics.length < 7 && bank.length)
          topics.push(
            bank.splice(Math.floor(Math.random() * bank.length), 1)[0],
          );
        return json(200, { topics });
      }
      const media = path.startsWith("/media/"),
        base = media ? data + "/media" : root + "/public";
      const file = resolve(
        base,
        path === "/" ? "index.html" : path.slice(media ? 7 : 1),
      );
      const type = mime[extname(file)];
      if (!file.startsWith(base + sep) || !type) return json(404, {});
      const size = statSync(file).size;
      let start = 0,
        end = size - 1;
      const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
      if (r) {
        start = +r[1];
        if (r[2]) end = Math.min(+r[2], end);
        if (start > end) return json(416, {});
        res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
      }
      res.writeHead(r ? 206 : 200, {
        "Content-Type": type,
        "Content-Length": end - start + 1,
        "Accept-Ranges": "bytes",
      });
      if (req.method === "HEAD") return res.end();
      createReadStream(file, { start, end })
        .on("error", () => res.destroy())
        .pipe(res);
    } catch (e) {
      if (req.method !== "POST") return json(404, {});
      json(400, {
        error: e.message.includes("UNIQUE")
          ? "같은 프로젝트 이름이 있습니다."
          : /^[가-힣]/.test(e.message)
            ? e.message
            : "입력값을 확인하세요.",
      });
    }
  }).listen(port, "127.0.0.1", () => {
    console.log("PitchBento http://127.0.0.1:" + port);
    run();
  });
