import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { queue, compose } from "../lib/queue.mjs";
import { open } from "../lib/store.mjs";
import { publisher } from "../lib/publish.mjs";
import { render } from "../lib/render.mjs";

function setup(t, live = false) {
  let clock = Date.parse("2026-12-01T16:00:00Z");
  const dir = mkdtempSync(join(tmpdir(), "pitchbento-"));
  const file = join(dir, "db");
  const db = open(file);
  const project = db.project(
    { name: "SayMyDay", description: "테스트", color: "#ee8855" },
    true,
  );
  const calls = [];
  const config = {
    live,
    accounts: { [project]: { youtube: "yt", instagram: "ig", threads: "th" } },
  };
  const client = {
    async send(...args) {
      calls.push(args);
      return {
        id: "post",
        status: "published",
        url: "https://example.com/post",
      };
    },
  };
  const options = {
    renderer: async () => ({ folder: "example" }),
    client,
    now: () => clock,
  };
  const q = queue(db, dir, config, options);
  const spec = {
    project,
    topics: ["안녕 | Hello!"],
    at: clock,
    channels: ["Threads"],
    mode: live ? "live" : "demo",
    confirm: "SayMyDay",
  };
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    db,
    q,
    dir,
    file,
    options,
    client,
    config,
    calls,
    spec,
    advance: (n) => (clock += n),
  };
}
test("KST campaign is atomic, survives restart, and does not send mock jobs", async (t) => {
  const { q, spec, file, dir, config, options, calls } = setup(t);
  const batch = {
    ...spec,
    topics: Array.from({ length: 7 }, (_, i) => "문장 " + i + " | phrase " + i),
    channels: ["Instagram", "Threads", "YouTube Shorts"],
  };
  assert.equal(q.plan(batch)[0].item.date, "2026-12-02");
  assert.equal(q.add(batch), 21);
  assert.throws(() =>
    q.add({ ...spec, topics: ["test | test", batch.topics[0]] }),
  );
  assert.equal(q.list().length, 21);
  const db2 = open(file);
  const other = queue(db2, dir, config, options);
  while (await other.tick()) {}
  assert.equal(q.list().filter((j) => j.status === "simulated").length, 3);
  assert.equal(calls.length, 0);
  db2.close();
});
test("account, live switch and exact brand approval are required", (t) => {
  const { q, spec, config } = setup(t);
  assert.throws(() => q.add({ ...spec, mode: "live" }));
  config.live = true;
  assert.throws(() => q.add({ ...spec, mode: "live", confirm: "" }));
  delete config.accounts.saymyday.threads;
  assert.throws(() => q.add({ ...spec, mode: "live" }));
});
test("only one worker claims a live job, receipt marks it published", async (t) => {
  const { q, spec, db, calls } = setup(t, true);
  q.add(spec);
  await Promise.all([q.tick(), q.tick()]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2], "th");
  assert.equal(calls[0][3], q.list()[0].id);
  assert.equal(db.read().history.length, 1);
  assert.equal(q.list()[0].status, "published");
});
test("interrupted request is held without blind retry", async (t) => {
  const { q, client, spec } = setup(t, true);
  client.send = async () => {
    throw Error("timeout");
  };
  q.add(spec);
  await q.tick();
  assert.equal(q.list()[0].status, "unknown");
  assert.equal(await q.tick(), false);
  assert.throws(() => q.add(spec));
});
test("pending post is checked, never reposted", async (t) => {
  const { q, client, spec, advance } = setup(t, true);
  client.send = async () => ({ status: "submitted", id: "remote" });
  client.status = async (id) => ({ status: "published", id });
  q.add(spec);
  await q.tick();
  assert.equal(q.list()[0].status, "submitted");
  advance(301000);
  await q.tick();
  assert.equal(q.list()[0].status, "published");
});
test("cancelled and stale live jobs do not post", async (t) => {
  const { q, spec, advance, calls } = setup(t, true);
  q.add(spec);
  q.cancel(q.list()[0]);
  q.add(spec);
  advance(31 * 60000);
  await q.tick();
  assert.deepEqual(
    q
      .list()
      .map((j) => j.status)
      .sort(),
    ["cancelled", "expired"],
  );
  assert.equal(calls.length, 0);
});
test("edits invalidate approved schedule and obsolete media", async (t) => {
  const { db, q, spec, calls } = setup(t, true);
  const item = compose(db.read().projects[0], spec.topics[0], "Instagram", "");
  const id = db.piece({ ...item, state: "게시 준비" }, { folder: "a" });
  const current = db.read().items[0];
  q.add({ ...spec, piece: id, version: current.updated });
  db.piece({ ...current, slides: ["new"] });
  assert.throws(() => db.piece(current));
  assert.equal(db.read().items[0].asset, null);
  await q.tick();
  assert.equal(calls.length, 0);
  assert.equal(q.list()[0].status, "failed");
});
test("Zernio request uploads media separately and includes idempotency key", async (t) => {
  const { dir, db } = setup(t);
  mkdirSync(dir + "/media/sample", { recursive: true });
  writeFileSync(dir + "/media/sample/reel.mp4", "data");
  const item = compose(
    db.read().projects[0],
    "test | hello",
    "YouTube Shorts",
    "",
  );
  const req = [];
  const client = publisher("secret", async (url, opts) => {
    req.push({ url, ...opts });
    return Response.json(
      url.endsWith("/presign")
        ? {
            uploadUrl: "https://storage.example.com",
            publicUrl: "https://cdn.example.com/v.mp4",
          }
        : {
            post: {
              _id: "id",
              platforms: [
                {
                  status: "published",
                  platformPostUrl: "https://example.com/short",
                },
              ],
            },
          },
    );
  });
  const result = await client.send(
    dir,
    { ...item, asset: { folder: "sample" } },
    "youtubeAccount",
    "job",
  );
  assert.equal(req[1].method, "PUT");
  assert.equal(req[1].headers.Authorization, undefined);
  assert.equal(req[2].headers["Idempotency-Key"], "job");
  assert.equal(
    JSON.parse(req[2].body).platforms[0].platformSpecificData.title,
    "test",
  );
  assert.equal(result.status, "published");
});
test("local media pipeline creates portrait PNG and playable MP4 container", async (t) => {
  const { dir, db } = setup(t);
  const brand = db.read().projects[0],
    item = compose(brand, "안녕 | Hello!", "YouTube Shorts", "");
  const asset = await render(dir, brand, item);
  const path = dir + "/media/" + asset.folder;
  assert.equal(asset.duration, 16);
  assert.ok(statSync(path + "/reel.mp4").size > 1000);
  assert.ok(statSync(path + "/04.png").size > 1000);
});
