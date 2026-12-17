import { createCanvas, loadImage } from "@napi-rs/canvas";
import ffmpeg from "@ffmpeg-installer/ffmpeg";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile, copyFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const encode = promisify(execFile);
const font = (size) =>
  `bold ${size}px "Helvetica Neue","Apple SD Gothic Neo","Noto Sans CJK KR",sans-serif`;
function lines(ctx, text, width) {
  const out = [];
  for (const paragraph of text.split("\n")) {
    let row = "";
    for (const word of paragraph.split(/\s+/)) {
      if (row && ctx.measureText(row + " " + word).width > width) {
        out.push(row);
        row = "";
      }
      if (row) row += " ";
      for (const ch of word) {
        if (ctx.measureText(row + ch).width > width) {
          out.push(row);
          row = "";
        }
        row += ch;
      }
    }
    out.push(row);
  }
  return out;
}
function draw(ctx, brand, content, i, h, logo, art) {
  const dark = i % 2 === 1,
    ink = "#272426",
    accent = brand.color,
    paper = "#fffaf2";
  const block = (x, y, w, height, r, c) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.roundRect(x, y, w, height, r);
    ctx.fill();
  };
  const text = (s, x, y, size, c, max = 880) => {
    ctx.font = font(size);
    ctx.fillStyle = c;
    ctx.fillText(s, x, y, max);
  };
  const start = h === 1920 ? 210 : 60;
  block(0, 0, 1080, h, 0, dark ? ink : paper);
  if (art) {
    const height = Math.min(h * 0.46, 800),
      top = h - height;
    const scale = Math.max(1080 / art.width, height / art.height);
    ctx.drawImage(
      art,
      (1080 - art.width * scale) / 2,
      top + (height - art.height * scale) / 2,
      art.width * scale,
      art.height * scale,
    );
    const fade = ctx.createLinearGradient(0, top - 100, 0, top + 160);
    fade.addColorStop(0, dark ? ink : paper);
    fade.addColorStop(0.38, dark ? ink : paper);
    fade.addColorStop(1, dark ? "#27242600" : "#fffaf200");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 1080, top + 160);
  }
  const fg = dark ? paper : ink;
  if (logo) ctx.drawImage(logo, 78, start, 84, 84);
  else block(78, start, 74, 74, 24, accent);
  text(brand.name, 180, start + 60, 42, fg, 638);
  text(`0${i + 1} / 0${content.slides.length}`, 850, start + 58, 34, fg);
  const body = content.slides[i];
  let size = 106,
    rows;
  const limit = art ? (h === 1920 ? 540 : 392) : 700;
  do {
    ctx.font = font(size);
    rows = lines(ctx, body, 865);
    if (rows.length * size * 1.28 < limit) break;
    size -= 2;
  } while (size > 30);
  if (rows.length * size * 1.28 >= limit + 30)
    throw Error("줄 수를 줄여 주세요.");
  const y = (art ? h * 0.365 : h / 2) - (rows.length - 1) * size * 0.64;
  if (!art) block(90, y - size - 54, 98, 16, 8, accent);
  rows.forEach((row, n) => text(row, 86, y + n * size * 1.28, size, fg));
  const foot = art ? start + 124 : h - start - 90;
  for (let n = 0; n < content.slides.length; n++) {
    const width = 900 / content.slides.length;
    block(
      90 + n * width,
      foot,
      width - 10,
      12,
      6,
      n <= i ? accent : dark ? "#494447" : "#e8e2d9",
    );
  }
  if (art) return;
  text(
    i === content.slides.length - 1 ? brand.name : content.title,
    90,
    foot - 56,
    34,
    fg,
    740,
  );
  if (i < content.slides.length - 1) text("→", 910, foot - 50, 60, fg);
}
export async function render(data, brand, piece) {
  if (piece.type === "게시글") return null;
  const folder = randomUUID(),
    dir = data + "/media/" + folder,
    video = piece.type === "숏폼";
  await mkdir(dir, { recursive: true });
  try {
    const h = video ? 1920 : 1350;
    const canvas = createCanvas(1080, h),
      ctx = canvas.getContext("2d");
    const logo =
      brand.id === "saymyday"
        ? await loadImage(data + "/media/avatar.png").catch(() => null)
        : null;
    for (let i = 0; i < piece.slides.length; i++) {
      const scene = ["conversation", "register", "speak", "review"][i % 4];
      const path = data + "/art/guide-" + scene + ".jpg";
      const art =
        brand.id === "saymyday" && existsSync(path)
          ? await loadImage(path)
          : null;
      draw(ctx, brand, piece, i, h, logo, art);
      await writeFile(
        dir + "/0" + (i + 1) + ".png",
        await canvas.encode("png"),
      );
    }
    await copyFile(dir + "/01.png", dir + "/cover.png");
    if (video) {
      const track = data + "/art/first-light.m4a";
      const audio =
        brand.id === "saymyday" && existsSync(track)
          ? [
              "-stream_loop",
              "-1",
              "-i",
              track,
              "-af",
              "volume=0.4,afade=t=out:st=" +
                (4 * piece.slides.length - 1) +
                ":d=1",
            ]
          : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"];
      await encode(
        process.env.FFMPEG_PATH || ffmpeg.path,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-framerate",
          "1/4",
          "-start_number",
          "1",
          "-i",
          "%02d.png",
          ...audio,
          "-vf",
          "fps=30,format=yuv420p",
          "-t",
          String(4 * piece.slides.length),
          "-c:v",
          "libx264",
          "-threads",
          "3",
          "-preset",
          "veryfast",
          "-crf",
          "19",
          "-c:a",
          "aac",
          "-movflags",
          "+faststart",
          "reel.mp4",
        ],
        { cwd: dir, timeout: 180000 },
      );
    }
    return {
      folder,
      duration: video ? 4 * piece.slides.length : 0,
      generated: true,
    };
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}
