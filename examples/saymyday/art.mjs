import { copyFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
export function artwork(source, data) {
  const assets = resolve(source, "../../apps/mobile/assets");
  mkdirSync(data + "/art", { recursive: true });
  for (const name of [
    "guide-conversation.jpg",
    "guide-register.jpg",
    "guide-review.jpg",
    "guide-speak.jpg",
    "first-light.m4a",
  ])
    copyFileSync(assets + "/" + name, data + "/art/" + name);
}
if (import.meta.main)
  artwork(
    resolve(process.argv[2] || "../saymyday/marketing/social"),
    resolve(process.env.PITCHBENTO_HOME || ".data"),
  );
