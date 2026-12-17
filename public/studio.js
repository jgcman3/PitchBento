const $ = (s) => document.querySelector(s),
  main = $("main"),
  dialog = $("dialog");
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const paths = {
  library: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  auto: "M13 2L4 14h7l-1 8 10-13h-8z",
  calendar: "M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4",
  plus: "M12 5v14 M5 12h14",
  down: "M6 9l6 6 6-6",
  close: "M6 6l12 12M6 18L18 6",
  search: "M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M16 16l5 5",
  숏폼: "M6 4l13 8-13 8z",
  카드뉴스: "M8 3h13v13H8z M4 8v12h12",
  게시글: "M4 5h16M4 12h16M4 19h11",
  Instagram:
    "M8 3h8q5 0 5 5v8q0 5-5 5H8q-5 0-5-5V8q0-5 5-5 M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 7h.3",
  "YouTube Shorts":
    "M8 5h8q6 0 6 5v4q0 5-6 5H8q-6 0-6-5v-4q0-5 6-5 M10 9l5 3-5 3z",
  Threads:
    "M20 8Q18 2 11 3T4 13Q5 22 13 21T20 15Q19 10 12 11T10 17Q16 19 16 11T8 9",
  prev: "M15 6l-6 6 6 6",
  next: "M9 6l6 6-6 6",
  download: "M12 3v12M7 10l5 5 5-5M4 16v5h16v-5",
};
const icon = (k) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k] || paths.library}"/></svg>`;
const types = ["숏폼", "카드뉴스", "게시글"],
  states = ["초안", "검토 중", "게시 준비", "게시 완료"],
  channels = ["Instagram", "YouTube Shorts", "Threads"];
const labels = {
  waiting: "예약됨",
  running: "실행 중",
  failed: "실패",
  created: "제작 완료",
  simulated: "모의 완료",
  published: "게시 완료",
  unknown: "확인 필요",
  submitted: "처리 중",
  cancelled: "취소됨",
  expired: "기한 만료",
};
const modes = { draft: "제작만", demo: "모의 게시", live: "실제 게시" };
const options = (a, v) =>
  a
    .map((k) => `<option ${v === k ? "selected" : ""}>${esc(k)}</option>`)
    .join("");
const kst = (t) => new Date(+t + 32400000).toISOString().slice(0, 16);
const stamp = (t) => kst(t).replace("T", " ");
const fromKst = (s) => Date.parse(s + ":00+09:00");
const badge = (p) =>
  p.id === "saymyday"
    ? '<img src="/media/avatar.png" alt="">'
    : `<span class="badge" style="background:${p.color}">${esc(p.name[0])}</span>`;
const button = (key, txt, cls = "", extra = "") =>
  `<button type="button" class="${cls}" data-action="${key}" ${extra}>${txt}</button>`;
let db,
  project,
  items,
  jobs,
  page = "library",
  filter = "전체",
  query = "",
  state = "",
  month = kst(Date.now()).slice(0, 7),
  timer;
async function api(path, body) {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "요청 실패");
  return v;
}
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 3500);
}
function modal(title, html, small = false) {
  dialog.className = small ? "small" : "";
  dialog.innerHTML = `<div class="pad"><div class="row"><h2>${title}</h2>${button("close", icon("close"), "", 'aria-label="닫기"')}</div>${html}<p id="error" role="alert"></p></div>`;
  dialog.querySelector("[data-action=close]").onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
dialog.onclose = () => dialog.replaceChildren();
function on(key, fn) {
  document
    .querySelectorAll('[data-action="' + key + '"]')
    .forEach((el) => (el.onclick = () => fn(el.dataset.id, el)));
}
async function refresh() {
  db = await api("workspace");
  project =
    db.projects.find((p) => p.id === localStorage.project) || db.projects[0];
  items = db.items.filter((i) => i.project === project?.id);
  jobs = db.jobs.filter((j) => j.project === project?.id);
  $("#switch").innerHTML = project
    ? badge(project) + esc(project.name) + icon("down")
    : "프로젝트 만들기";
  $("#switch").onclick = () => (project ? switcher() : projectForm());
  draw();
}
function draw() {
  $("nav").innerHTML = [
    ["library", "콘텐츠"],
    ["calendar", "캘린더"],
    ["auto", "자동화"],
  ]
    .map(([k, v]) => button(k, icon(k) + v, page === k ? "active" : ""))
    .join("");
  for (const k of ["library", "calendar", "auto"])
    on(k, () => {
      page = k;
      refresh().catch((e) => toast(e.message));
    });
  if (!project) {
    main.innerHTML = `<div class="empty"><h2>첫 브랜드를 등록해 보세요</h2><p class="note">프로젝트별로 원고와 예약을 관리할 수 있어요.</p>${button("brand", "프로젝트 만들기", "primary")}</div>`;
    on("brand", () => projectForm());
    return;
  }
  if (page === "calendar") return calendar();
  if (page === "auto") return automation();
  main.innerHTML = `<div class="row heading"><h1>콘텐츠 라이브러리<small>${items.length}</small></h1><div class="actions">${button("campaign", icon("auto") + "자동 제작", "white")}${button("new", icon("plus") + "새 콘텐츠", "primary")}</div></div>
 <div class="toolbar"><div class="tabs">${["전체", ...types].map((t) => button("tab", t + " <small>" + items.filter((i) => t === "전체" || i.type === t).length + "</small>", filter === t ? "active" : "", `data-id="${t}"`)).join("")}</div>
 <div class="actions"><label class="search">${icon("search")}<input type="search" placeholder="콘텐츠 검색" value="${esc(query)}"></label>
 <select id="state" aria-label="상태 필터"><option value="">모든 상태</option>${options(states, state)}</select></div></div><div class="grid"></div>`;
  on("new", () => edit());
  on("campaign", () => campaign());
  on("tab", (v) => {
    filter = v;
    draw();
  });
  $(".search input").oninput = (e) => {
    query = e.target.value;
    grid();
  };
  $("#state").onchange = (e) => {
    state = e.target.value;
    grid();
  };
  grid();
}
function bindItems() {
  on("item", (id) => edit(items.find((i) => i.id === id)));
}
function grid() {
  $(".grid").innerHTML =
    items
      .filter(
        (i) =>
          (!query ||
            [i.title, i.caption, ...i.slides]
              .join(" ")
              .toLowerCase()
              .includes(query.toLowerCase())) &&
          (!state || state === i.state) &&
          (filter === "전체" || filter === i.type),
      )
      .map((i) => {
        const f = i.asset?.folder,
          video = i.type === "숏폼",
          status = jobs.find(
            (j) =>
              j.piece === i.id &&
              ["waiting", "running", "submitted"].includes(j.status),
          );
        const img = video
          ? "cover.png"
          : {
              "01-cafe": "04.png",
              "02-dishes": "02.png",
              "03-hello": "03.png",
            }[f] || "01.png";
        return button(
          "item",
          `<div class="cover ${video ? f?.slice(3) : "news"} ${i.asset?.generated ? "generated" : ""}" style="background:${project.color}">${f ? `<img loading="lazy" src="/media/${f}/${img}" alt="">` : `<div class="generic">${esc(i.slides[0])}</div>`}<span class="type">${icon(i.type)}${i.type}</span>${f ? `<span class="duration">${video ? "0:" + String(Math.ceil(i.asset.duration)).padStart(2, "0") : i.slides.length + "장"}</span>` : ""}</div>
 <div class="info"><div class="row"><h3>${esc(i.title)}</h3><span class="state s${status ? 2 : states.indexOf(i.state)}">${status ? labels[status.status] : i.state}</span></div><div class="meta">${icon(i.channel)} ${esc(i.channel)} <i></i> ${status ? stamp(status.at) : i.date || "일정 미정"}</div></div>`,
          "card",
          `data-id="${i.id}"`,
        );
      })
      .join("") || '<div class="empty">표시할 콘텐츠가 없습니다.</div>';
  bindItems();
}
function switcher() {
  modal(
    "프로젝트 전환",
    db.projects
      .map((p) =>
        button(
          "select",
          badge(p) + esc(p.name),
          "pick " + (p.id === project.id ? "active" : ""),
          `data-id="${p.id}"`,
        ),
      )
      .join("") +
      button("change", "현재 프로젝트 설정") +
      button("brand", icon("plus") + "새 프로젝트"),
    true,
  );
  on("select", (id) => {
    localStorage.project = id;
    query = state = "";
    filter = "전체";
    dialog.close();
    refresh();
  });
  on("change", () => projectForm(project));
  on("brand", () => projectForm());
}
function submit(fn) {
  $("dialog form").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    try {
      await fn(Object.fromEntries(new FormData(e.target)), btn.value);
    } catch (error) {
      if ($("#error")) $("#error").textContent = error.message;
      else toast(error.message);
    } finally {
      btn.disabled = false;
    }
  };
}
function projectForm(p = {}) {
  modal(
    "프로젝트 설정",
    `<form class="form"><label>브랜드명<input name="name" maxlength="50" required value="${esc(p.name)}"></label><label>브랜드 색상<input type="color" name="color" value="${p.color || "#c6f195"}"></label><label>소개<textarea rows="4" name="description" maxlength="300">${esc(p.description)}</textarea></label>${p.id ? `<p class="note">연동 ID · ${p.id}</p>` : ""}<button class="primary">저장</button></form>`,
    true,
  );
  submit(async (v) => {
    localStorage.project = (await api("project", { id: p.id, ...v })).id;
    dialog.close();
    filter = "전체";
    query = state = "";
    await refresh();
  });
}
function edit(i) {
  const item = i || {
    slides: [""],
    type: "게시글",
    channel: "Threads",
    state: "초안",
  };
  modal(
    i ? "콘텐츠 편집" : "새 콘텐츠",
    `<form><div class="edit"><div class="preview"></div><div class="form">
 <label>제목<input name="title" required maxlength="96" value="${esc(item.title)}"></label>
 <div class="fields"><label>형식<select name="type">${options(types, item.type)}</select></label><label>채널<select name="channel">${options(channels, item.channel)}</select></label>
 <label>상태<select name="state">${options(states, item.state)}</select></label><label>계획일<input type="date" name="date" value="${esc(item.date)}"></label></div>
 <label>게시 문구<textarea name="caption" rows="7" maxlength="6000" required>${esc(item.caption)}</textarea></label>
 <details ${i ? "" : "open"}><summary>장면 원고 · 빈 줄로 구분</summary><p class="note">최대 8장, 장당 150자입니다. 장면이나 형식을 바꾸면 기존 파일 대신 새로 제작합니다.</p><textarea name="slides" rows="6">${esc(item.slides.join("\n\n"))}</textarea></details>
 <p class="note">계획일은 캘린더용입니다. 제작 및 게시 시각은 예약에서 정합니다.</p></div></div>
 <div class="tools">${button("copy", "문구 복사", "white")}<button class="white" value="schedule">저장 후 예약</button><button class="primary" value="save">저장</button></div></form>`,
  );
  const form = $("dialog form"),
    area = $(".preview");
  let index = 0;
  const slides = () =>
    form.elements.slides.value === item.slides.join("\n\n")
      ? item.slides
      : form.elements.slides.value
          .trim()
          .split(/\n\s*\n/)
          .filter(Boolean);
  function preview() {
    const type = form.elements.type.value,
      rows = slides();
    if (index >= rows.length) index = 0;
    const f = item.asset?.folder,
      same =
        f &&
        type === item.type &&
        form.elements.slides.value === item.slides.join("\n\n");
    const video = type === "숏폼",
      url = same
        ? `/media/${f}/${video ? "reel.mp4" : "0" + (index + 1) + ".png"}`
        : "";
    area.innerHTML =
      (same
        ? video
          ? `<video controls playsinline src="${url}"></video>`
          : `<img src="${url}" alt="장면 ${index + 1}">`
        : `<pre>${esc(type === "게시글" ? form.elements.caption.value : rows[index] || "장면 원고를 입력해 주세요.")}</pre>`) +
      ((!video && type !== "게시글" && rows.length > 1) ||
      (video && !same && rows.length > 1)
        ? `<div class="row">${button("prev", icon("prev"), "", 'aria-label="이전"')} ${index + 1} / ${rows.length} ${button("next", icon("next"), "", 'aria-label="다음"')}</div>`
        : "") +
      (url
        ? `<a href="${url}" class="btn" download>${icon("download")}${video ? "영상 저장" : "현재 장 저장"}</a>`
        : "");
    on("prev", () => {
      index = (index + rows.length - 1) % rows.length;
      preview();
    });
    on("next", () => {
      index = (index + 1) % rows.length;
      preview();
    });
  }
  preview();
  for (const k of ["type", "slides", "caption"])
    form.elements[k].oninput = preview;
  on("copy", async (_, b) => {
    await navigator.clipboard.writeText(form.elements.caption.value);
    b.textContent = "복사됨";
  });
  submit(async (v, action) => {
    const rows = slides();
    const { id } = await api("piece", {
      ...v,
      id: i?.id,
      updated: i?.updated,
      project: project.id,
      slides: rows.length ? rows : [v.title],
    });
    await refresh();
    if (action === "schedule") campaign(items.find((a) => a.id === id));
    else {
      dialog.close();
      toast("저장했습니다.");
    }
  });
}
function calendar() {
  const d = new Date(month + "-01T00:00:00Z"),
    days = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
  const cells = Array.from({ length: days }, (_, i) => {
    const day = month + "-" + String(i + 1).padStart(2, "0");
    const events = jobs.filter(
      (j) => kst(j.at).startsWith(day) && j.status !== "cancelled",
    );
    return `<div class="day ${day === kst(Date.now()).slice(0, 10) ? "today" : ""}">${i + 1}${events.map((j) => button(j.piece ? "item" : "autoList", esc(stamp(j.at).slice(-5) + " " + j.title), "", `data-id="${j.piece}" title="${esc(j.channel + " · " + labels[j.status])}"`)).join("")}${items
      .filter((x) => x.date === day && !events.some((j) => j.piece === x.id))
      .map((x) => button("item", esc(x.title), "", `data-id="${x.id}"`))
      .join("")}</div>`;
  });
  main.innerHTML = `<div class="row"><h1>캘린더</h1>${button("campaign", icon("auto") + "자동 제작", "primary")}</div><div class="paper"><div class="row">${button("prevMonth", icon("prev"), "", 'aria-label="이전 달"')}<h2>${month.replace("-", "년 ")}월</h2>${button("nextMonth", icon("next"), "", 'aria-label="다음 달"')}</div><div class="month">${[..."일월화수목금토"].map((t) => `<div class="week">${t}</div>`).join("")}${'<div class="day"></div>'.repeat(d.getUTCDay())}${cells.join("")}</div><p class="note">한국 시간 기준 · 계획일 및 실행 일정</p></div>`;
  function move(n) {
    d.setUTCMonth(d.getUTCMonth() + n);
    month = d.toISOString().slice(0, 7);
    calendar();
  }
  on("prevMonth", () => move(-1));
  on("nextMonth", () => move(1));
  on("autoList", () => {
    page = "auto";
    draw();
  });
  bindItems();
  on("campaign", () => campaign());
}
function automation() {
  const connected = db.connected[project.id] || [];
  main.innerHTML = `<div class="row"><h1>자동화</h1>${button("campaign", icon("plus") + "자동 제작", "primary")}</div>
 <div class="paper"><h3>게시 채널</h3><div class="links">${channels.map((c) => `<span>${icon(c)} ${c} <b class="state s${connected.includes(c) ? 3 : 0}">${connected.includes(c) ? "설정됨" : "미설정"}</b></span>`).join("")}</div>
 <p class="note">${connected.length ? "실제 게시는 승인한 예약에만 적용됩니다." : "지금은 외부 전송 없이 제작과 모의 게시가 가능합니다. 실제 게시 설정은 README의 채널 연결 항목을 참고하세요."}</p></div>
 <div class="paper"><div class="row"><h3>예약과 실행 기록</h3>${button("reload", "새로고침", "white")}</div><p class="note">한국 시간 기준 · 브라우저를 닫아도 서버가 켜져 있으면 실행됩니다.</p>
 ${
   [...jobs]
     .sort(
       (a, b) =>
         (a.status === "waiting" ? 0 : 1) - (b.status === "waiting" ? 0 : 1) ||
         (a.status === "waiting" ? a.at - b.at : b.at - a.at),
     )
     .map(
       (j) =>
         `<div class="job"><div><small>${stamp(j.at)} · ${modes[j.mode]} · ${esc(j.channel)}</small><h3>${esc(j.title)}</h3><p class="note">${esc(j.detail)}</p></div><div class="actions"><span class="state s${["failed", "unknown", "expired"].includes(j.status) ? 1 : ["created", "published", "simulated"].includes(j.status) ? 3 : 2}">${labels[j.status]}</span>${j.status === "waiting" ? button("cancel", "취소", "white", `data-id="${j.id}"`) : ""}${j.piece ? button("item", "열기", "white", `data-id="${j.piece}"`) : ""}${j.url ? `<a class="btn" target="_blank" rel="noreferrer" href="${esc(j.url)}">게시물</a>` : ""}</div></div>`,
     )
     .join("") ||
   '<div class="empty">예약된 작업이 없습니다.<br>소재와 시간을 정하면 첫 콘텐츠를 자동으로 제작합니다.</div>'
 }</div>`;
  on("campaign", () => campaign());
  on("reload", () => refresh());
  bindItems();
  on("cancel", async (id) => {
    try {
      await api("cancel", { id, project: project.id });
      await refresh();
    } catch (e) {
      toast(e.message);
    }
  });
}
function campaign(item, draft) {
  const connected = db.connected[project.id] || [];
  const selected = draft?.channels || channels;
  modal(
    item ? "제작 및 게시 예약" : "자동 제작",
    `<form class="form">
 ${
   item
     ? `<div><b>${esc(item.title)}</b> · ${esc(item.channel)} · ${item.type}</div>`
     : `<div><div class="row"><b>하루 한 소재</b>${project.id === "saymyday" ? button("suggest", "생활표현 7개 불러오기", "white") : ""}</div><p class="note">한 줄에 질문과 답을 | 로 구분하세요. 첫 실행일부터 매일 한 줄씩 순서대로 제작합니다.</p>
 <textarea name="topics" required rows="6" placeholder="오늘 몇 시에 끝나? | What time do you finish today?" style="width:100%">${esc(draft?.topics.join("\n"))}</textarea></div><div class="links">${channels.map((c, i) => `<label class="check"><input name="channels" type="checkbox" value="${c}" ${selected.includes(c) ? "checked" : ""}>${c} · ${["피드", "숏폼", "게시글"][i]}</label>`).join("")}</div><label>Instagram 형식<select name="instagram"><option>카드뉴스</option><option ${draft?.reels ? "selected" : ""}>릴스</option></select></label>`
 }
 <div class="fields"><label>첫 실행 시각 · 한국 시간<input name="at" type="datetime-local" value="${kst(draft?.at || Date.now() + 120000)}" required></label>
 <label>실행 방식<select name="mode">${Object.entries(modes)
   .map(
     ([k, v]) =>
       `<option value="${k}" ${draft?.mode === k ? "selected" : ""} ${k === "live" && (!connected.length || (item && item.state !== "게시 준비")) ? "disabled" : ""}>${v}</option>`,
   )
   .join("")}</select></label></div>
 <p class="note">제작만 선택하면 결과를 라이브러리에서 검토할 수 있어요. 모의 게시도 외부로 전송되지 않습니다. 실제 게시를 선택하면 지정한 시각부터 제작 직후 전송합니다.</p>
 <label id="confirm" style="display:none">실제 전송 승인 · 프로젝트명 ${esc(project.name)} 입력<input name="confirm" autocomplete="off"></label>
 <div class="tools"><button class="primary">실행 계획 확인</button></div></form>`,
  );
  const form = $("dialog form");
  form.elements.mode.onchange = () =>
    ($("#confirm").style.display =
      form.elements.mode.value === "live" ? "grid" : "none");
  form.elements.mode.onchange();
  on("suggest", async () => {
    try {
      const { topics } = await api("topics");
      if (!topics.length) throw Error("남은 소재가 없습니다.");
      form.elements.topics.value = topics.join("\n");
    } catch (e) {
      $("#error").textContent = e.message;
    }
  });
  submit(async (v) => {
    const payload = {
      project: project.id,
      at: fromKst(v.at),
      mode: v.mode,
      reels: v.instagram === "릴스",
      confirm: v.confirm,
      piece: item?.id,
      version: item?.updated,
      topics: v.topics
        ?.split("\n")
        .map((x) => x.trim())
        .filter(Boolean),
      channels: new FormData(form).getAll("channels"),
    };
    const { entries } = await api("preview", payload);
    modal(
      "실행 계획 확인",
      `<form class="form"><div><h3>${modes[v.mode]} · ${entries.length}건</h3><p class="note">${v.mode === "live" ? "승인 시 선택한 채널에 실제로 게시됩니다." : "외부 서비스로 전송하지 않습니다."}</p></div><div class="review">${entries.map(({ item: i, at }) => `<details><summary>${stamp(at)} · ${esc(i.channel)} · ${esc(i.title)}</summary><pre>${esc(i.caption)}\n\n${i.type === "게시글" ? "" : esc(i.slides.join("\n—\n"))}</pre></details>`).join("")}</div><div class="tools">${button("back", "수정", "white")}<button class="primary">${v.mode === "live" ? "실제 게시 승인 및 예약" : "예약 확정"}</button></div></form>`,
    );
    on("back", () => campaign(item, payload));
    submit(async () => {
      const r = await api("schedule", payload);
      dialog.close();
      page = "auto";
      await refresh();
      toast(r.count + "건을 예약했습니다.");
    });
  });
}
refresh().catch((e) => toast(e.message));
setInterval(() => {
  if (page === "auto" && !dialog.open && !document.hidden)
    refresh().catch(() => toast("서버 연결을 확인하세요."));
}, 10000);
