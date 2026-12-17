import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";

export const channels = {
  "YouTube Shorts": "youtube",
  Instagram: "instagram",
  Threads: "threads",
};
export function settings(data) {
  const file = data + "/channels.json";
  const accounts = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : {};
  const key = process.env.ZERNIO_API_KEY;
  return { accounts, key, live: process.env.PITCHBENTO_LIVE === "1" && !!key };
}
export function check(item) {
  const platform = channels[item.channel];
  if (!platform || typeof platform !== "string")
    throw Error("지원하지 않는 채널입니다.");
  if (platform === "youtube" && item.type !== "숏폼")
    throw Error("YouTube에는 숏폼을 선택하세요.");
  if (platform === "instagram" && item.type === "게시글")
    throw Error("Instagram에는 카드뉴스 또는 숏폼이 필요합니다.");
  if (
    !item.caption.trim() ||
    [...item.caption].length >
      { youtube: 5000, instagram: 2200, threads: 500 }[platform]
  )
    throw Error("본문이 비어 있거나 채널 글자 수를 초과했습니다.");
  return platform;
}
export function receipt(response) {
  const post = response.post || response;
  const id = post._id || response.postId;
  if (!id) throw Error("게시 번호를 확인할 수 없습니다.");
  const target = post.platforms?.[0];
  const status = target?.status || post.status;
  const url = target?.platformPostUrl;
  return {
    id,
    status:
      status === "published"
        ? "published"
        : ["failed", "partial", "cancelled", "canceled"].includes(status)
          ? "failed"
          : "submitted",
    url: typeof url === "string" && url.startsWith("https://") ? url : "",
  };
}
export function publisher(key, request = fetch) {
  async function api(path, body, id) {
    const response = await request("https://zernio.com/api/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        ...(id ? { "Idempotency-Key": id } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(120000),
      redirect: "error",
    });
    if (!response.ok) throw Error("채널 API 응답 " + response.status);
    return response.json();
  }
  return {
    async status(id) {
      return receipt(await api("posts/" + encodeURIComponent(id)));
    },
    async send(data, item, accountId, jobId) {
      const platform = check(item);
      const video = item.type === "숏폼";
      const mediaItems = [];
      const names = video
        ? ["reel.mp4"]
        : item.type === "게시글"
          ? []
          : item.slides.map((_, i) => "0" + (i + 1) + ".png");
      for (const filename of names) {
        const buf = await readFile(
          data + "/media/" + item.asset.folder + "/" + filename,
        );
        const contentType = video ? "video/mp4" : "image/png";
        const { uploadUrl, publicUrl } = await api("media/presign", {
          filename,
          contentType,
          size: buf.length,
        });
        if (
          !uploadUrl?.startsWith("https://") ||
          !publicUrl?.startsWith("https://")
        )
          throw Error("업로드 주소 오류");
        const result = await request(uploadUrl, {
          method: "PUT",
          body: buf,
          headers: { "Content-Type": contentType },
          redirect: "error",
          signal: AbortSignal.timeout(120000),
        });
        if (!result.ok) throw Error("미디어 업로드 실패");
        mediaItems.push({ url: publicUrl, type: video ? "video" : "image" });
      }
      const target = { platform, accountId };
      if (platform === "youtube")
        target.platformSpecificData = {
          title: item.title,
          visibility: "public",
        };
      return receipt(
        await api(
          "posts",
          {
            content: item.caption,
            mediaItems,
            platforms: [target],
            publishNow: true,
          },
          jobId,
        ),
      );
    },
  };
}
