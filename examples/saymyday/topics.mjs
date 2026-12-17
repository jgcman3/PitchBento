import { resolve } from "node:path";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
export function catalog(source, data) {
  const path = resolve(
    source,
    "../../supabase/migrations/202612140005_daily_expression_catalog.sql",
  );
  const rows = readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => /^\s*\('/.test(l))
    .map((l) =>
      [...l.matchAll(/'((?:[^']|'')*)'/g)].map((m) =>
        m[1].replaceAll("''", "'"),
      ),
    );
  if (rows.length < 1 || rows.some((r) => r.length !== 7))
    throw Error("Check expression columns");
  const topics = [...new Set(rows.map((r) => r[2] + " | " + r[3]))];
  mkdirSync(data, { recursive: true });
  writeFileSync(data + "/saymyday.json", JSON.stringify(topics));
  console.log(rows.length, "rows,", topics.length, "distinct topics");
}
if (import.meta.main)
  catalog(
    resolve(process.argv[2] || "../saymyday/marketing/social"),
    resolve(process.env.PITCHBENTO_HOME || ".data"),
  );
