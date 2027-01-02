/* The page "Playbook" (#playbook): what one team runs, over all games. Sorted on the server
 * (pipeline/play_kinds.py and named_plays.py); what the user moves or answers counts here too.
 * Other possessions stay in the quarter's own Playbook tab. At the end, for the first page:
 * what the app learned from the user's reviews (backend/learning.py). Not on the shared page. */
const $ = (selector) => document.querySelector(selector);
const { api, toast, escapeHtml: safe, fmtTime, openJob, seekTo, goHome } = window.courtWords;
const { watchPlay, closePlay, keepPlay } = window.courtPlay;
const T = (korean, english) => (window.courtLanguage() === "en" ? english : korean);
const body = document.body, SHARED = body.classList.contains("shared");      // there: only plays the user named or confirmed
const KINDS = { fast_break: ["속공", "Fast break"], inbound: ["드로인 (위치 불분명)", "Throw-in (spot unclear)"], press_break: ["프레스 돌파", "Press break"], handoff: ["핸드오프 플레이", "Handoff play"] };
// FIBA: a throw-in is taken from the sideline or from the endline (pipeline/play_kinds.py)
const LINES = { sideline: ["사이드라인 드로인", "Sideline throw-in"], frontcourt_endline: ["엔드라인 드로인", "Endline throw-in"], backcourt_endline: ["백코트 엔드라인 드로인", "Backcourt endline throw-in"] };
const opened = new Set();
let alike = [], looking = false, teams = null, team = localStorage.getItem("cv-fives-team") || "LM", against = "", jobsSeen = "", stale = true, asking = false, learned = {};

const isOpen = () => body.classList.contains("book-open");
// the public page's address also holds its key and what is open
const words = () => new URLSearchParams(location.hash.slice(1));
const mine = () => (SHARED ? words().has("playbook") : location.hash === "#playbook");
const addressOf = (on) => {
  if (!SHARED) return on ? "#playbook" : location.pathname + location.search;
  const now = words();
  for (const key of on ? ["open", "stats"] : ["playbook"]) now.delete(key);
  if (on) now.set("playbook", "1");
  return `#${now}`;
};
const shown = () => teams?.find((each) => each.name === team) || teams?.[0];
const clock = (seconds) => fmtTime(Math.floor(seconds)).replace(/\.\d$/, "");
const nameOf = (play) => play.name || (play.kind === "inbound" && LINES[play.line] ? T(...LINES[play.line]) : KINDS[play.kind] ? T(...KINDS[play.kind]) : T("직접 추가한 플레이", "Added by you"));
const quarterOf = (play) => T(`${play.quarter}Q`, `Q${play.quarter}`);
const FOUND_BY_RULE = ["Five", "L"]; // the other names were given by the user
const times = (count) => T(`${count}번`, count === 1 ? "once" : count === 2 ? "twice" : `${count} times`);

/* Set plays with a name first, then the others, each by how often. */
function groupsOf(plays) {
  const groups = new Map();
  for (const play of plays) {
    const name = play.name || (KINDS[play.kind] ? [play.kind, play.kind === "inbound" && play.line].filter(Boolean).join(" ") : "added");
    if (!groups.has(name)) groups.set(name, { key: name, named: !!play.name, label: nameOf(play), plays: [], asks: [] });
    groups.get(name).plays.push(play);
  }
  return groups;
}

function row(play, ask) {
  const result = ask ? "" : !play.finished ? T("미완성", "Not finished") : play.points ? T(`${play.points}점`, `${play.points} ${play.points === 1 ? "point" : "points"}`) : T("득점 없음", "No points");
  const answer = (yes, word) => `<button class="btn ghost small" type="button" data-answer="${yes ? "yes" : "no"}" data-play='${safe(JSON.stringify({ job: play.job, name: play.name, team: play.side, start: play.start, end: play.end }))}'>${word}</button>`;
  const from = play.from ?? play.start;
  return `<li class="book-row"><button class="btn ghost small" type="button" data-watch="${safe(play.job)}" data-at="${from}" data-end="${play.end}"${play.board === false ? " data-noboard" : ""} data-title="${safe(`${team} ${nameOf(play)}, vs ${play.against} ${quarterOf(play)} ${clock(from)}`)}">▶ ${clock(from)}</button>
    <span class="book-where"><span translate="no">vs ${safe(play.against)}${play.title ? `, ${safe(play.title)}` : ""}</span> ${quarterOf(play)}</span>
    ${ask ? `<span>${T(`${safe(play.name)} 플레이인가요?`, `Is this ${safe(play.name)}?`)}</span> ${answer(true, T("예", "Yes"))} ${answer(false, T("아니요", "No"))}` : `<span class="book-result">${result}</span>
    <button class="btn plain small" type="button" data-open="${safe(play.job)}" data-at="${from}">${T("쿼터 열기", "Open quarter")}</button>${!SHARED && play.name && !FOUND_BY_RULE.includes(play.name) ? answer(false, T("이름 삭제", "Remove name")) : ""}`}</li>`;
}

function draw() {
  const putBack = keepPlay();      // the open clip stays open
  drawPage();
  putBack();
}
function drawPage() {
  const page = $("#bookPage"), one = shown();
  page.setAttribute("aria-label", T("플레이북", "Playbook"));
  if (!teams) { page.innerHTML = `<p class="hint">${T("불러오는 중…", "Loading…")}</p>`; return; }
  if (!one) { page.innerHTML = `<p class="hint">${T("아직 분석한 경기가 없습니다.", "No games have been analyzed yet.")}</p>`; return; }
  const rivals = [...new Set(one.plays.map((play) => play.against))].sort(), held = document.activeElement?.id;
  if (!rivals.includes(against)) against = "";
  const fits = (play) => !against || play.against === against, groups = groupsOf(one.plays.filter(fits));
  for (const ask of one.asks.filter(fits)) groups.get(ask.name)?.asks.push(ask);
  const inOrder = [...groups.values()].sort((a, b) => b.named - a.named || b.plays.length - a.plays.length);
  page.innerHTML = `<div class="g-tools"><div class="g-sort"><label for="bookTeam">${T("팀", "Team")}</label>
      <select id="bookTeam" translate="no">${teams.map((each) => `<option${each === one ? " selected" : ""}>${safe(each.name)}</option>`).join("")}</select></div>
      <div class="g-sort"><label for="bookAgainst">${T("상대", "Opponent")}</label>
      <select id="bookAgainst"><option value="">${T("모든 상대", "All opponents")}</option>${rivals.map((name) => `<option value="${safe(name)}" translate="no"${name === against ? " selected" : ""}>${safe(name)}</option>`).join("")}</select></div></div>
    ${inOrder.length ? `<div class="book-list">${inOrder.map(({ key, label, plays, asks }) => {
    const open = opened.has(key), done = plays.filter((play) => play.finished), scored = done.filter((play) => play.points).length, broken = plays.length - done.length;
    return `<section class="book-group"><button class="book-head" type="button" data-group="${safe(key)}" aria-expanded="${open}"><b>${safe(label)}</b>
        <span>${T(`${done.length}회 시도, ${scored ? `${scored}회 득점` : "득점 없음"}`, `Run ${times(done.length)}, ${scored ? `scored ${times(scored)}` : "no scores"}`)}</span>
        <span class="hint">${[broken ? T(`미완성 ${broken}회`, `${broken} not finished`) : "", asks.length ? T(`확인할 장면 ${asks.length}개`, `${asks.length} to check`) : ""].filter(Boolean).join(", ")}</span></button>
      ${open ? `<ul class="who-list">${plays.map((play) => row(play, false)).join("")}${asks.map((play) => row(play, true)).join("")}</ul>` : ""}</section>`;
  }).join("")}</div>` : `<p class="hint">${T("플레이북에 들어갈 플레이가 없습니다.", "No plays for the playbook here.")}</p>`}`;
  if (!SHARED) drawAlike(page, one.name);
  if (held) document.getElementById(held)?.focus({ preventScroll: true });
}

/* ------------------------------------------------ plays that look alike and have no name yet (backend/look_alikes.py) */
const typing = () => document.activeElement?.name === "name" && $("#bookPage").contains(document.activeElement);
const begun = new Map(); // what the user typed and cleared; the page is drawn again every few seconds
const keyOf = (group) => `${group.team} ${group.plays.map((play) => `${play.job}@${play.t}`).join(" ")}`;
function keepAlike(form) {
  const off = [...form.querySelectorAll("[name=play]")].filter((box) => !box.checked).map((box) => Number(box.value));
  begun.set(keyOf(alike[Number(form.dataset.alike)]), { off, name: form.elements.name.value });
}

function drawAlike(page, name) {
  const mine = alike.filter((group) => group.team === name);
  if (!mine.length && !looking) return;
  page.insertAdjacentHTML("beforeend", `<section class="book-alike"><h2>${T("비슷한 플레이", "Similar plays")}</h2>
    <p class="hint">${mine.length ? T("선수들의 움직임이 서로 비슷한 공격입니다. 같은 플레이라면 이름을 붙이세요. 플레이가 아닌 장면은 체크를 해제하세요.", "Possessions where the players move in a similar way. If it is a play, give it a name. Uncheck any clip that does not belong.") : T("비슷한 플레이를 찾는 중입니다.", "Looking for similar plays.")}</p>
    ${mine.map((group) => [group, begun.get(keyOf(group)) || { off: [], name: "" }]).map(([group, kept]) => `<form class="book-group" data-alike="${alike.indexOf(group)}"><ul class="who-list">${group.plays.map((play, index) => `<li class="book-row"><input type="checkbox" name="play" value="${index}"${kept.off.includes(index) ? "" : " checked"} aria-label="${T("이 플레이에 포함", "Belongs to this play")}">
      <button class="btn ghost small" type="button" data-watch="${safe(play.job)}" data-at="${play.t}" data-end="${play.end}" data-title="${safe(`${name} vs ${play.against} ${quarterOf(play)} ${clock(play.t)}`)}">▶ ${clock(play.t)}</button>
      <span class="book-where"><span translate="no">vs ${safe(play.against)}${play.title ? `, ${safe(play.title)}` : ""}</span> ${quarterOf(play)}</span></li>`).join("")}</ul>
      <div class="alike-name"><input type="text" name="name" maxlength="40" required value="${safe(kept.name)}" placeholder="${T("플레이 이름", "Name of the play")}" aria-label="${T("플레이 이름", "Name of the play")}">
        <button class="btn small" type="submit">${T("이름 저장", "Save name")}</button><button class="btn ghost small" type="button" data-noplay>${T("플레이 아님", "Not a play")}</button></div></form>`).join("")}</section>`);
}

async function answerAlike(form, name) {
  const group = alike[Number(form.dataset.alike)], chosen = [...form.querySelectorAll("[name=play]:checked")].map((box) => group.plays[Number(box.value)]);
  const plays = (name ? chosen : group.plays).map(({ job, side, t, end }) => ({ job, side, t, end }));
  document.activeElement?.blur();
  if (!plays.length) return toast(T("장면을 하나 이상 선택하세요.", "Choose at least one clip."), "error");
  try {
    alike = (await api("/api/look-alikes", { method: "PUT", body: JSON.stringify({ name, plays }) })).groups;
    await load();
  } catch (err) { toast(err.message, "error"); }
}
$("#bookPage").addEventListener("input", (event) => {
  const form = event.target.closest("[data-alike]");
  if (form) keepAlike(form);
});
$("#bookPage").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = event.target.elements.name.value.trim();
  if (name) answerAlike(event.target, name);
});

async function load() {
  if (asking) return;
  asking = true;
  try { teams = (await api("/api/team-playbook")).teams; stale = false; if (isOpen() && !typing()) draw(); } catch (_) { /* asked again with the next look at the jobs */ }
  if (!SHARED) try {
    const now = await api("/api/look-alikes");
    if (typing()) return; // the form still belongs to the groups it was drawn from
    ({ looking, groups: alike } = now);
    if (isOpen()) draw();
  } catch (_) { /* the page works without them */ }
  asking = false;
}

/* ------------------------------------------------ the page */
function open() {
  if (body.classList.contains("job-open") && !SHARED) goHome();
  body.classList.add("book-open");
  draw();
  window.scrollTo(0, 0);
  if (stale || !teams) load();
}
function close(opensGame = false) {
  if (!isOpen()) return;
  body.classList.remove("book-open");
  closePlay();
  if (mine() && !(SHARED && opensGame)) history.replaceState(null, "", addressOf(false));   // there shared.js writes the game into it
}
$("#bookBtn").addEventListener("click", () => { location.hash = addressOf(true); if (!isOpen()) open(); });
addEventListener("hashchange", () => (mine() ? open() : close()));
document.addEventListener("job-opened", () => { stale = true; close(true); });        // it may be corrected there
document.addEventListener("at-home", () => close());
document.addEventListener("language", () => { if (isOpen()) draw(); drawLearned(); });
document.addEventListener("jobs", ({ detail }) => {
  const now = detail.map((job) => [job.id, job.status, job.finished_at, job.title].join()).join(";");
  if (now !== jobsSeen) { stale = true; loadLearned(); }
  jobsSeen = now;
  if (isOpen() && stale) load();
});
function mark() {
  const here = isOpen() && (SHARED || !body.classList.contains("job-open"));
  if (SHARED && here) $("#allGames").removeAttribute("aria-current");          // marked by shared.js
  here ? $("#bookBtn").setAttribute("aria-current", "page") : $("#bookBtn").removeAttribute("aria-current");
}
new MutationObserver(mark).observe(body, { attributes: true, attributeFilter: ["class"] });

$("#bookPage").addEventListener("change", ({ target }) => {
  if (!["bookTeam", "bookAgainst"].includes(target.id)) return;
  if (target.id === "bookTeam") { team = target.value; localStorage.setItem("cv-fives-team", team); }
  if (target.id === "bookAgainst") against = target.value;
  draw();
});
$("#bookPage").addEventListener("click", async ({ target }) => {
  const group = target.closest("[data-group]"), watch = target.closest("[data-watch]"), quarter = target.closest("[data-open]"), none = target.closest("[data-noplay]"), answer = target.closest("[data-answer]");
  if (group) {
    const key = group.dataset.group;
    if (!opened.delete(key)) opened.add(key);
    draw();
    return [...document.querySelectorAll("[data-group]")].find((each) => each.dataset.group === key)?.focus({ preventScroll: true });
  }
  if (watch) return watchPlay(watch);
  if (quarter) { await openJob(quarter.dataset.open); return seekTo(Number(quarter.dataset.at)); }
  if (none) return answerAlike(none.closest("form"), "");
  if (!answer) return;
  const { job, ...play } = JSON.parse(answer.dataset.play);
  try {
    await api(`/api/jobs/${job}/set-plays`, { method: "PUT", body: JSON.stringify({ ...play, yes: answer.dataset.answer === "yes" }) });
    await load();
  } catch (err) { toast(err.message, "error"); }
});
if (mine()) setTimeout(open);

/* ------------------------------------------------ the first page: what was learned */
function drawLearned() {
  if (SHARED) return;
  const box = $("#homeLearned");
  if (!learned.enough) { box.innerHTML = ""; return; }
  const { plays, games } = learned;
  box.innerHTML = `<h2>${T("리뷰에서 배운 것", "Learned from your reviews")}</h2><p class="hint">${learned.used
    ? T(`${games}경기에서 확인한 플레이 ${plays}개로 학습했습니다. 이제 틀렸을 가능성이 큰 플레이를 먼저 물어봅니다.`, `Learned from ${plays} reviewed plays in ${games} games. The plays most likely to be wrong now come first.`)
    : T(`${games}경기에서 확인한 플레이 ${plays}개로 학습해 봤지만 더 낫지 않아 바꾸지 않았습니다.`, `Tried to learn from ${plays} reviewed plays in ${games} games. The results did not improve, so nothing was changed.`)}</p>`;
}
async function loadLearned() {
  if (SHARED) return;
  try { learned = await api("/api/learning"); drawLearned(); } catch (_) { /* with the next look at the jobs */ }
}
