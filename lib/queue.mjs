import { randomUUID } from "node:crypto";
import { check, channels, publisher } from "./publish.mjs";
import { render } from "./render.mjs";

export function compose(project, topic, channel, date) {
  const [front, back] = topic.split("|").map((x) => x.trim());
  if (
    !front ||
    !back ||
    front.length > 86 ||
    back.length > 125 ||
    topic.split("|").length !== 2
  )
    throw Error("각 줄에 짧은 질문과 답을 | 로 구분해 주세요.");
  const quiz = project.id === "saymyday";
  const title = front;
  const slides = quiz
    ? [
        front,
        "영어로 뭐라고 할까요?\n3초만 생각해 보세요.",
        back,
        "이번엔 화면을 가리고\n한 번 더 말해 보세요.",
      ]
    : [front, back, project.description.slice(0, 140) || project.name];
  const caption = quiz
    ? `“${front}”\n\n영어로 바로 떠오르나요?\n\n${back}\n\n오늘 이 말을 쓸 일이 생기면 소리 내어 말해 보세요.\n\n#SayMyDay #생활영어 #영어회화`
    : `${front}\n\n${back}\n\n${project.name}`;
  return {
    project: project.id,
    title,
    type:
      channel === "Threads"
        ? "게시글"
        : channel === "Instagram"
          ? "카드뉴스"
          : "숏폼",
    channel,
    date,
    caption,
    slides,
    state: "검토 중",
  };
}
export function queue(
  store,
  data,
  config,
  { renderer = render, client = publisher(config.key), now = Date.now } = {},
) {
  const { sql } = store;
  sql.exec(`CREATE TABLE IF NOT EXISTS jobs(
 id TEXT PRIMARY KEY,project TEXT REFERENCES projects,piece TEXT REFERENCES pieces,
 channel TEXT,account TEXT,mode TEXT,at INTEGER,status TEXT,topic TEXT,plan TEXT,version INTEGER,
 changed INTEGER,detail TEXT DEFAULT '',remote TEXT DEFAULT '',url TEXT DEFAULT '');
 CREATE INDEX IF NOT EXISTS due ON jobs(status,at);
 CREATE UNIQUE INDEX IF NOT EXISTS once_live ON jobs(piece,channel) WHERE mode='live' AND status NOT IN ('cancelled','failed','expired');
 CREATE UNIQUE INDEX IF NOT EXISTS once_topic ON jobs(project,topic,channel) WHERE topic<>'' AND status NOT IN ('cancelled','failed','expired');`);
  const account = (project, channel) =>
    config.accounts[project]?.[channels[channel]];
  const readPiece = (id) => {
    const row = sql.prepare("SELECT * FROM pieces WHERE id=?").get(id);
    return (
      row && {
        ...JSON.parse(row.data),
        id,
        project: row.project,
        updated: row.updated,
      }
    );
  };
  const getProject = (id) =>
    sql.prepare("SELECT * FROM projects WHERE id=?").get(id);
  function plan(p) {
    const project = getProject(p.project);
    if (!project || !["draft", "demo", "live"].includes(p.mode))
      throw Error("프로젝트와 실행 방식을 확인하세요.");
    const entries = [];
    if (p.piece) {
      const item = readPiece(p.piece);
      if (!item || item.project !== p.project || item.updated !== p.version)
        throw Error("최신 원고를 다시 열어 주세요.");
      if (p.mode === "live" && item.state !== "게시 준비")
        throw Error("게시 준비 상태의 원고만 게시할 수 있습니다.");
      entries.push({ item, topic: "", at: p.at });
    } else {
      if (
        !Array.isArray(p.topics) ||
        !p.topics.length ||
        p.topics.length > 31 ||
        !Array.isArray(p.channels) ||
        !p.channels.length ||
        p.channels.length > 3
      )
        throw Error("소재 1~31개와 채널을 선택하세요.");
      for (const [i, line] of p.topics.entries()) {
        const at = p.at + i * 86400000;
        const date = new Date(at + 9 * 3600000).toISOString().slice(0, 10);
        for (const channel of p.channels) {
          const topic = line.trim();
          const item = compose(project, topic, channel, date);
          if (channel === "Instagram" && p.reels) item.type = "숏폼";
          entries.push({ item, topic, at });
        }
      }
    }
    for (const { item, at } of entries) {
      check(item);
      if (
        !Number.isSafeInteger(at) ||
        at < now() - 60000 ||
        at > now() + 366 * 86400000
      )
        throw Error("앞으로 1년 안의 실행 시각을 선택하세요.");
      if (
        p.mode === "live" &&
        (!config.live ||
          !account(project.id, item.channel) ||
          p.confirm !== project.name)
      )
        throw Error("연결된 계정과 프로젝트 승인 문구를 확인하세요.");
    }
    return entries;
  }
  function add(p) {
    const entries = plan(p);
    sql.exec("BEGIN IMMEDIATE");
    try {
      for (const { item, topic, at } of entries) {
        if (
          item.id &&
          sql
            .prepare(
              "SELECT 1 FROM jobs WHERE piece=? AND status IN ('waiting','running','submitted','unknown')",
            )
            .get(item.id)
        )
          throw Error("이미 대기 중인 원고입니다.");
        sql
          .prepare(
            `INSERT INTO jobs(id,project,piece,channel,account,mode,at,status,topic,plan,version,changed) VALUES(?,?,?,?,?,?,?,'waiting',?,?,?,?)`,
          )
          .run(
            randomUUID(),
            item.project,
            item.id || null,
            item.channel,
            p.mode === "live" ? account(item.project, item.channel) : "",
            p.mode,
            at,
            topic,
            JSON.stringify(item),
            item.updated || null,
            now(),
          );
      }
      sql.exec("COMMIT");
      return entries.length;
    } catch (e) {
      sql.exec("ROLLBACK");
      if (e.message.includes("UNIQUE"))
        throw Error("같은 소재가 이미 이 채널에 예약되었거나 제작되었습니다.");
      throw e;
    }
  }
  function update(j, status, detail = "", remote = j.remote, url = j.url) {
    sql
      .prepare(
        "UPDATE jobs SET status=?,detail=?,changed=?,remote=?,url=? WHERE id=?",
      )
      .run(status, detail, now(), remote, url, j.id);
  }
  function finish(j, r) {
    if (r.status === "published") {
      const item = readPiece(j.piece);
      if (item.updated === j.version)
        store.piece({ ...item, state: "게시 완료" });
    }
    update(
      j,
      r.status,
      r.status === "failed"
        ? "채널에서 게시 실패"
        : r.status === "submitted"
          ? "채널 처리 중"
          : "게시 확인",
      r.id,
      r.url,
    );
  }
  async function tick() {
    sql
      .prepare(
        `UPDATE jobs SET status='unknown',detail='실행 중단 · 중복 방지를 위해 확인 필요' WHERE status='running' AND changed<?`,
      )
      .run(now() - 30 * 60000);
    const j = sql
      .prepare(
        `UPDATE jobs SET status='running',changed=? WHERE id=(SELECT id FROM jobs WHERE (status='waiting' AND at<=?) OR (status='submitted' AND changed<?) ORDER BY at,rowid LIMIT 1) RETURNING *`,
      )
      .get(now(), now(), now() - 5 * 60000);
    if (!j) return false;
    let sending = false;
    try {
      if (
        j.mode === "live" &&
        (!config.live || j.account !== account(j.project, j.channel))
      ) {
        update(
          j,
          j.remote ? "unknown" : "failed",
          "채널 연결 또는 계정이 변경되었습니다.",
        );
        return true;
      }
      if (j.remote) {
        finish(j, await client.status(j.remote));
        return true;
      }
      if (j.mode === "live" && j.at < now() - 30 * 60000) {
        update(j, "expired", "30분이 지나 게시 보류");
        return true;
      }
      let item = JSON.parse(j.plan);
      const valid = () => !j.piece || readPiece(j.piece)?.updated === j.version;
      if (!valid())
        throw Error("예약 후 원고가 수정되었습니다. 다시 예약하세요.");
      if (!item.asset && item.type !== "게시글")
        item.asset = await renderer(data, getProject(j.project), item);
      if (!valid()) throw Error("제작 중 원고가 변경되었습니다.");
      if (!j.piece || (!JSON.parse(j.plan).asset && item.asset)) {
        j.piece = store.piece(item, item.asset);
        item = readPiece(j.piece);
        j.version = item.updated;
        sql
          .prepare("UPDATE jobs SET piece=?,version=? WHERE id=?")
          .run(j.piece, j.version, j.id);
      }
      if (j.mode !== "live") {
        update(
          j,
          j.mode === "demo" ? "simulated" : "created",
          j.mode === "demo"
            ? "모의 게시 완료 · 외부 전송 없음"
            : "라이브러리에 저장됨",
        );
        return true;
      }
      sending = true;
      finish(j, await client.send(data, item, j.account, j.id));
    } catch (e) {
      if (j.remote) update(j, "submitted", "상태 확인 지연 · 재조회 예정");
      else
        update(
          j,
          sending ? "unknown" : "failed",
          sending
            ? "전송 결과 불명 · 채널 확인 후 처리"
            : /^[가-힣]/.test(e.message)
              ? e.message
              : "제작 실패 · 인코더와 파일을 확인하세요.",
        );
    }
    return true;
  }
  return {
    add,
    plan,
    tick,
    cancel(p) {
      if (
        !sql
          .prepare(
            "UPDATE jobs SET status='cancelled',changed=? WHERE id=? AND project=? AND status='waiting'",
          )
          .run(now(), p.id, p.project).changes
      )
        throw Error("대기 중인 예약만 취소할 수 있습니다.");
    },
    list() {
      return sql
        .prepare(
          "SELECT id,project,piece,channel,mode,at,status,detail,url,topic,json_extract(plan,'$.title') AS title FROM jobs ORDER BY at DESC,rowid DESC",
        )
        .all();
    },
    connected() {
      return config.live
        ? Object.fromEntries(
            store
              .read()
              .projects.map((p) => [
                p.id,
                Object.keys(channels).filter((c) => account(p.id, c)),
              ]),
          )
        : {};
    },
  };
}
