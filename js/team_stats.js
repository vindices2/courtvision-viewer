/* The page "Team stats" (#stats): one team, three tabs. The tabs are drawn by fives.js and mixes.js,
 * which hear of the team with "team-stats". Here: opening and closing, the team, the short explanation of
 * a term (any element with data-tip), and how a number was worked out. Not on the shared page. */
const $ = (selector) => document.querySelector(selector);
const { api, escapeHtml: safe } = window.courtWords;
const T = (korean, english) => (window.courtLanguage() === "en" ? english : korean);
const body = document.body, SHARED = body.classList.contains("shared");   // the public page: counted values only
const TABS = SHARED ? ["shots", "fives"] : ["shots", "fives", "mixes", "try"];
let teams = null, tab = "shots", jobsSeen = "", stale = true, asking = false;
let team = localStorage.getItem("cv-fives-team") || "LM";

const signed = (value) => (value > 0 ? `+${value}` : String(value));
const term = (label, tip, sort = "", now = null) => (sort
  ? `<button class="term" type="button" data-sort="${sort}" data-tip="${tip}">${label}${now?.key === sort ? `<i aria-hidden="true">${now.down ? "↓" : "↑"}</i>` : ""}</button>`
  : `<span class="term" tabindex="0" data-tip="${tip}">${label}</span>`);
const ariaSort = (sort, now) => (now?.key === sort ? ` aria-sort="${now.down ? "descending" : "ascending"}"` : "");
const nextSort = (now, key, upFirst = []) => ({ key, down: now.key === key ? !now.down : !upFirst.includes(key) });

/* Points per 100 possessions in both directions, with the numbers they come from. */
function work(row, extra = "") {
  const sides = [[T("득점", "Scored"), row.points, row.possessions], [T("실점", "Allowed"), row.against, row.defended]];
  const values = sides.map(([, points, balls]) => (balls ? (100 * points) / balls : 0)), top = Math.max(...values, 1);
  return `<div class="work">${sides.map(([label, points, balls], index) => `<span class="work-label">${label}</span><i class="work-bar"><i style="width:${((100 * values[index]) / top).toFixed(1)}%"></i></i>
    <span class="work-how">${balls ? T(`${points}점 ÷ 공격권 ${balls}회 × 100 = ${values[index].toFixed(1)}`, `${points} points ÷ ${balls} possessions × 100 = ${values[index].toFixed(1)}`) : T("공격권이 없습니다", "No possessions")}</span>`).join("")}
    <span class="work-label">${T("득실차", "Net")}</span><span class="work-sum">${values[0].toFixed(1)} − ${values[1].toFixed(1)} = ${signed((values[0] - values[1]).toFixed(1))}</span>${extra}</div>`;
}
const dayOf = (text) => (!text ? T("날짜 없음", "No date") : T(text.replaceAll("-", "."), new Date(`${text}T00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" })));
window.teamStats = { T, signed, term, ariaSort, nextSort, work, dayOf, SHARED };

/* ------------------------------------------------ the explanation of a term: hover, keyboard or tap */
const tip = document.createElement("div");
tip.className = "term-tip"; tip.id = "termTip"; tip.setAttribute("role", "tooltip"); tip.setAttribute("translate", "no"); tip.hidden = true;
body.append(tip);
let touched = false;
function showTip(at) {
  tip.textContent = at.dataset.tip;
  tip.hidden = false;
  at.setAttribute("aria-describedby", "termTip");
  const box = at.getBoundingClientRect(), own = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(box.right - own.width, document.documentElement.clientWidth - own.width - 8))}px`;
  tip.style.top = `${box.bottom + own.height + 12 > innerHeight ? box.top - own.height - 6 : box.bottom + 6}px`;
}
const hideTip = () => { tip.hidden = true; };
document.addEventListener("click", () => { if (!document.activeElement?.matches("[data-tip]")) hideTip(); });
document.addEventListener("pointerdown", (event) => { touched = event.pointerType !== "mouse"; if (!event.target.closest("[data-tip]")) hideTip(); });
document.addEventListener("pointerover", ({ target, pointerType }) => { const at = target.closest?.("[data-tip]"); if (pointerType === "mouse") at ? showTip(at) : hideTip(); });
document.addEventListener("focusin", ({ target }) => { if (target.matches("[data-tip]") && (touched || target.matches(":focus-visible"))) showTip(target); });
document.addEventListener("focusout", hideTip);
document.addEventListener("keydown", ({ key }) => { touched = false; if (key === "Escape") hideTip(); });
addEventListener("scroll", hideTip, { passive: true, capture: true });

/* ------------------------------------------------ the page */
const isOpen = () => body.classList.contains("stats-open");
// the public page's address also holds its key and what is open
const words = () => new URLSearchParams(location.hash.slice(1));
const mine = () => (SHARED ? words().has("stats") : location.hash.startsWith("#stats"));
const addressOf = (name) => {
  if (!SHARED) return name ? `#stats/${name}` : location.pathname + location.search;
  const now = words();
  if (name) { now.set("stats", name); now.delete("open"); } else now.delete("stats");
  return `#${now}`;
};

function draw() {
  if (teams) window.localNames.apply(teams);
  const one = teams?.find((each) => each.name === team) || teams?.[0];
  const label = { fives: T("5인 조합", "Lineups"), shots: T("슛 위치", "Shot profiles"), mixes: T("유형 조합", "Style mixes"), try: T("시도해 볼 조합", "Groups to try") };
  const held = document.activeElement?.closest?.("#statsHead") ? document.activeElement.id : "";
  $("#statsHead").innerHTML = `<h2>${T("팀 기록", "Team stats")}</h2>${!teams ? `<p class="hint">${T("불러오는 중…", "Loading…")}</p>`
    : !one ? `<p class="hint">${T("아직 분석한 경기가 없습니다.", "No game has been analysed yet.")}</p>` : `<div class="g-tools"><div class="g-sort"><label for="statsTeam">${T("팀", "Team")}</label>
      <select id="statsTeam" translate="no">${teams.map((each) => `<option${each === one ? " selected" : ""}>${safe(each.name)}</option>`).join("")}</select></div>
      <span class="hint">${T(`${one.games}경기, ${one.quarters}개 쿼터`, `${one.games} ${one.games === 1 ? "game" : "games"}, ${one.quarters} ${one.quarters === 1 ? "quarter" : "quarters"}`)}</span>${window.localNames.button()}</div>
    <div class="tabs segmented" role="tablist">${TABS.map((name) => `<button class="tab${name === tab ? " active" : ""}" type="button" role="tab" id="statsTab-${name}" aria-selected="${name === tab}" data-stats="${name}">${label[name]}</button>`).join("")}</div>`}`;
  hideTip();
  for (const name of TABS) $(`#stats-${name}`).hidden = name !== tab || !one;
  if (held) document.getElementById(held)?.focus({ preventScroll: true });
  document.dispatchEvent(new CustomEvent("team-stats", { detail: one || null }));
}

async function load() {
  if (asking) return;
  asking = true;
  try { teams = (await api("/api/fives")).teams; stale = false; if (isOpen()) draw(); } catch (_) { /* asked again with the next look at the jobs */ }
  asking = false;
}

function open() {
  const wanted = SHARED ? words().get("stats") : location.hash.split("/")[1];
  if (TABS.includes(wanted)) tab = wanted;
  if (body.classList.contains("job-open") && !SHARED) window.courtWords.goHome();
  body.classList.add("stats-open");
  draw();
  window.scrollTo(0, 0);
  if (stale || !teams) load();
}
function close(opensGame = false) {
  body.classList.remove("stats-open");
  window.courtWords.closeGamePlayer();
  hideTip();
  if (mine() && !(SHARED && opensGame)) history.replaceState(null, "", addressOf(""));   // there shared.js writes the game into it
}

$("#statsBtn").addEventListener("click", () => { location.hash = addressOf(tab); if (!isOpen()) open(); });
addEventListener("hashchange", () => (mine() ? open() : isOpen() && close()));
document.addEventListener("job-opened", () => { stale = true; close(true); });        // it may be corrected there
document.addEventListener("at-home", () => { if (isOpen()) close(); });
document.addEventListener("box-shown", () => { stale = true; });
document.addEventListener("language", () => { if (isOpen()) draw(); });
document.addEventListener("names-changed", ({ detail }) => { if (detail.typed) window.localNames.apply(teams || []); else if (isOpen()) draw(); });
document.addEventListener("jobs", ({ detail }) => {
  const now = detail.map((job) => [job.id, job.status, job.finished_at, job.title].join()).join(";");
  if (now !== jobsSeen) stale = true;
  jobsSeen = now;
  if (isOpen() && stale) load();
});
$("#statsHead").addEventListener("change", ({ target }) => { team = target.value; localStorage.setItem("cv-fives-team", team); draw(); });
$("#statsHead").addEventListener("click", ({ target }) => {
  const one = target.closest("[data-stats]");
  if (!one) return;
  tab = one.dataset.stats;
  history.replaceState(null, "", addressOf(tab));
  draw();
});
/* The way that is on show is marked at the top; inside a game it is neither. */
function mark() {
  if (SHARED) {                                    // "All games" is marked by shared.js
    if (isOpen()) { $("#statsBtn").setAttribute("aria-current", "page"); $("#allGames").removeAttribute("aria-current"); }
    else $("#statsBtn").removeAttribute("aria-current");
    return;
  }
  for (const [button, here] of [["#homeBtn", !isOpen() && !body.classList.contains("job-open")], ["#statsBtn", isOpen() && !body.classList.contains("job-open")]]) {
    here ? $(button).setAttribute("aria-current", "page") : $(button).removeAttribute("aria-current");
  }
}
new MutationObserver(mark).observe(body, { attributes: true, attributeFilter: ["class"] });
mark();
if (mine()) setTimeout(open);                     // after the other two are there
