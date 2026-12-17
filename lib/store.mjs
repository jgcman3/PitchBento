import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export const types = ["숏폼", "카드뉴스", "게시글"];
export const states = ["초안", "검토 중", "게시 준비", "게시 완료"];
function field(s, limit, required = false) {
  if (typeof s !== "string" || s.length > limit || (required && !s.trim()))
    throw Error("입력한 내용을 확인하세요.");
  return s.trim();
}
function requireThat(ok) {
  if (!ok) throw Error("유효하지 않은 항목입니다.");
}
export function open(file) {
  const sql = new DatabaseSync(file);
  sql.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL COLLATE NOCASE, color TEXT NOT NULL, description TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pieces(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects, data TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, piece TEXT REFERENCES pieces, project TEXT NOT NULL REFERENCES projects, title TEXT, channel TEXT, at INTEGER);
  `);
  return {
    sql,
    close() {
      sql.close();
    },
    read() {
      return {
        projects: sql.prepare("SELECT * FROM projects ORDER BY rowid").all(),
        items: sql
          .prepare("SELECT * FROM pieces ORDER BY updated DESC,rowid DESC")
          .all()
          .map(({ data, ...r }) => ({ ...JSON.parse(data), ...r })),
        history: sql.prepare("SELECT * FROM history ORDER BY id DESC").all(),
      };
    },
    project(p, seed = false) {
      const id = seed ? "saymyday" : p.id || randomUUID();
      const values = [
        field(p.name, 50, true),
        field(p.color, 7, true),
        field(p.description, 300),
        id,
      ];
      requireThat(/^#[a-f0-9]{6}$/i.test(p.color));
      if (p.id && !seed)
        requireThat(
          sql
            .prepare(
              "UPDATE projects SET name=?,color=?,description=? WHERE id=?",
            )
            .run(...values).changes,
        );
      else
        sql
          .prepare(
            "INSERT INTO projects(name,color,description,id) VALUES (?,?,?,?)",
          )
          .run(...values);
      return id;
    },
    piece(p, asset = null) {
      const id = p.id || randomUUID();
      const existing = sql.prepare("SELECT * FROM pieces WHERE id=?").get(id);
      if (p.id) requireThat(existing && p.project === existing.project);
      if (existing && existing.updated !== p.updated)
        throw Error("다른 창에서 변경했습니다. 새로고침해 주세요.");
      requireThat(types.includes(p.type) && states.includes(p.state));
      requireThat(
        !p.date ||
          (/^\d{4}-\d\d-\d\d$/.test(p.date) &&
            new Date(p.date).toISOString().slice(0, 10) === p.date),
      );
      requireThat(
        Array.isArray(p.slides) && p.slides.length >= 1 && p.slides.length <= 8,
      );
      const old = JSON.parse(existing?.data || "{}");
      const slides = p.slides.map((s) => field(s, 150, true));
      const same =
        JSON.stringify(slides) === JSON.stringify(old.slides) &&
        old.type === p.type;
      const record = {
        title: field(p.title, 96, true),
        type: p.type,
        state: p.state,
        caption: field(p.caption, 6000),
        channel: field(p.channel, 45, true),
        date: p.date || "",
        slides,
        asset: asset ?? (same ? old.asset : null),
      };
      sql.exec("BEGIN IMMEDIATE");
      try {
        sql
          .prepare(
            "INSERT INTO pieces VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated",
          )
          .run(
            id,
            p.project,
            JSON.stringify(record),
            Math.max(Date.now(), (existing?.updated || 0) + 1),
          );
        if (p.state === "게시 완료" && old.state !== p.state)
          sql
            .prepare(
              "INSERT INTO history(piece,project,title,channel,at) VALUES(?,?,?,?,?)",
            )
            .run(id, p.project, record.title, record.channel, Date.now());
        sql.exec("COMMIT");
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
      return id;
    },
  };
}
