import { artwork } from "./art.mjs";
import { catalog as importTopics } from "./topics.mjs";
import { copyFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { open } from "../../lib/store.mjs";
const source = resolve(process.argv[2] || "../saymyday/marketing/social");
const data = resolve(process.env.PITCHBENTO_HOME || ".data");
importTopics(source, data);
artwork(source, data);
const catalog = JSON.parse(readFileSync(source + "/launch.json", "utf8"));
const list = catalog.series;
const files = ["avatar.png"];
for (const p of list) {
  if (!/^[a-z0-9-]+$/.test(p.id) || p.scenes.length !== 4)
    throw Error("Unknown template");
  for (const name of [
    "cover.png",
    "reel.mp4",
    "01.png",
    "02.png",
    "03.png",
    "04.png",
  ])
    files.push(p.id + "/" + name);
}
for (const f of files)
  if (!existsSync(source + "/dist/" + f)) throw Error("Missing file " + f);
mkdirSync(data + "/media", { recursive: true });
const db = open(data + "/studio.sqlite");
if (db.read().projects.some((p) => p.id === "saymyday"))
  throw Error("SayMyDay already imported");
for (const p of list) mkdirSync(data + "/media/" + p.id, { recursive: true });
for (const f of files)
  copyFileSync(source + "/dist/" + f, data + "/media/" + f);
const project = db.project(
  { name: "SayMyDay", color: "#f7ad88", description: catalog.profile.bio },
  true,
);
for (const type of ["카드뉴스", "숏폼"])
  for (const p of [...list].reverse()) {
    const slides = p.scenes.map((s) => s.lines.join("\n") + "\n" + s.sub);
    db.piece(
      {
        project,
        type,
        title: p.label,
        slides,
        channel: type === "숏폼" ? "YouTube Shorts" : "Instagram",
        state: "검토 중",
        caption: p.caption,
        date: "",
      },
      { folder: p.id, duration: p.scenes.reduce((a, s) => a + s.seconds, 0) },
    );
  }
db.close();
console.log("Imported", list.length * 2, "local drafts");
