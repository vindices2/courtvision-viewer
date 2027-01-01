/* Players' names on the public page, which itself only knows shirt numbers. They are typed or loaded from a
 * file there, stay in that browser (localStorage) and are never sent. The owner's app saves that file.
 * A name typed in a box score (shared.js) counts for all games of that player, and the other way round. */
const $ = (selector) => document.querySelector(selector);
const { api, escapeHtml: safe, toast } = window.courtWords;
const T = (korean, english) => (window.courtLanguage() === "en" ? english : korean);
const SHARED = document.body.classList.contains("shared"), KEPT = "cv-team-names";
const LONGEST = 60, BIGGEST = 200000;
let team = null;

const read = (key) => { try { const found = JSON.parse(localStorage.getItem(key)); return found && typeof found === "object" ? found : {}; } catch (_) { return {}; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const labelOf = (player) => player.label || (player.label = SHARED ? player.name : `#${player.worn.join("/")}`);
const clean = (name) => (typeof name === "string" ? name.trim().slice(0, LONGEST) : "");

function nameOf(name, player, all = read(KEPT)) {
  const own = all[name]?.[labelOf(player)];
  if (own) return clean(own);
  for (const [game, shirt] of player.shirts || []) { const typed = clean(read(`cv-names-${game}`)[shirt]); if (typed) return typed; }
  return "";
}
/* One player, for the team's page and for every box score here. */
function keep(name, player, typed) {
  const all = read(KEPT), own = (all[name] ||= {}), called = clean(typed);
  called ? (own[labelOf(player)] = called) : delete own[labelOf(player)];
  write(KEPT, all);
  for (const [game, shirt] of player.shirts || []) {
    const known = read(`cv-names-${game}`);
    called ? (known[shirt] = called) : delete known[shirt];
    write(`cv-names-${game}`, known);
  }
}
/* typed: the table stays as it is, so that the next field keeps the focus */
const changed = (typed) => document.dispatchEvent(new CustomEvent("names-changed", { detail: { typed } }));
function trying(work, typed = false) {
  try { work(); } catch (_) { toast(T("이 브라우저에서는 이름을 저장할 수 없습니다.", "Names cannot be saved in this browser."), "error"); }
  changed(typed);
}

/* A player who has worn more than one number gets an asterisk, explained once under the table. */
const star = ({ worn: all }) => (all.length > 1 ? "*" : "");
const footnote = (players) => (!Object.values(players).some(star) ? "" : `<p class="hint">${T("* 등번호를 두 개 이상 사용한 선수입니다. 굵은 번호를 가장 많은 쿼터에서 사용했습니다.", "* Has worn more than one number. The one worn in the most quarters is in bold.")}</p>`);
/* The number worn in the most quarters is bold, the others are gray; with as many of another, the later one. */
function numbers(player) {
  const { worn, quarters = [] } = player, label = labelOf(player);
  if (worn.length < 2 || !quarters.length) return `<span class="worn">${safe(label)}${star(player)}</span>`;
  const most = quarters.lastIndexOf(Math.max(...quarters));
  return `<span class="worn">${worn.map((number, at) => { const sign = at ? "/" : "#"; return at !== most ? `<i class="no">${sign}${number}</i>` : at ? `<i class="no">/</i><b>${number}</b>` : `<b>#${number}</b>`; }).join("")}*${safe(label.slice(worn.join("/").length + 1))}</span>`;
}
const worn = ({ worn: all, quarters }) => all.map((number, at) => (quarters ? T(`#${number}: ${quarters[at]}개 쿼터`, `#${number}: ${quarters[at]} ${quarters[at] === 1 ? "quarter" : "quarters"}`) : `#${number}`)).join(", ");

/* How many quarters each number was worn, from [game, side, number, quarters]. */
const counted = (player) => player.worn.map((number) => (player.wore || []).reduce((sum, [, , one, quarters]) => sum + (one === number ? quarters : 0), 0));
function apply(teams) {
  if (!SHARED) { for (const one of teams) for (const player of Object.values(one.players)) player.quarters ||= counted(player); return; }
  const all = read(KEPT);
  for (const one of teams) for (const player of Object.values(one.players)) {
    const label = labelOf(player);
    player.called = nameOf(one.name, player, all);
    player.name = player.called || label;
  }
}
const usual = ({ worn: all, quarters = [] }) => `#${all[quarters.length ? quarters.lastIndexOf(Math.max(...quarters)) : all.length - 1]}`;
/* All numbers, then the name if there is one. As "names": the number only where there is no name. */
const html = (player, as = "both") => { const name = SHARED ? player.called : player.name; return name && as === "names" ? safe(name) : `${numbers(player)}${name && as === "both" ? ` ${safe(name)}` : ""}`; };
const text = (player) => (!SHARED && player.name ? `${usual(player)} ${player.name}` : player.name || usual(player));

/* The owner's app: the file for the public page. */
const button = () => (SHARED ? "" : `<button class="btn ghost small" type="button" id="namesSave" data-tip="${T("모든 팀의 선수 이름을 이 컴퓨터에 파일로 저장합니다. 공개 페이지의 '슛 위치' 탭에서 이 파일을 불러오면 해당 브라우저에만 이름이 표시됩니다.", "Saves all player names to a file on this computer. Load it in the Shot profiles tab of the public page to show the names in that browser only.")}">${T("이름 파일 저장", "Save names file")}</button>`);
/* The public page: a field beside each number in the shot profiles, and what happens to the names. */
const field = (key, player) => `<input class="name-field" type="text" maxlength="${LONGEST}" autocomplete="off" enterkeyhint="next" translate="no" data-player="${safe(key)}" placeholder="${T("이름", "Name")}" aria-label="${T(`${safe(labelOf(player))} 이름`, `Name of ${safe(labelOf(player))}`)}" value="${safe(player.called || "")}">`;
const tools = () => `<p class="hint">${T("이름은 이 브라우저에만 저장됩니다. 업로드되지 않으며 다른 방문자에게 보이지 않습니다.", "Names are saved in this browser only. They are not uploaded, and other visitors cannot see them.")}</p>
  <div class="names-tools"><button class="btn ghost small" type="button" id="namesLoad">${T("이름 파일 불러오기", "Load names file")}</button><input type="file" id="namesFile" accept=".json,application/json" hidden>
    <button class="btn ghost small" type="button" id="namesSave">${T("파일로 저장", "Save file")}</button><button class="btn ghost small" type="button" id="namesDrop">${T("이름 모두 지우기", "Delete all names")}</button></div>`;

/* { court_vision_names: 1, teams: { team: { "#0/21": name } } } */
async function save() {
  const { teams } = await api("/api/fives"), all = read(KEPT), found = {};
  for (const one of teams) {
    const players = Object.values(one.players), times = new Map();
    for (const player of players) times.set(labelOf(player), (times.get(labelOf(player)) || 0) + 1);
    const names = players.map((player) => [labelOf(player), SHARED ? nameOf(one.name, player, all) : player.name]).filter(([label, name]) => name && times.get(label) === 1);
    if (names.length) found[one.name] = Object.fromEntries(names);
  }
  if (!Object.keys(found).length) return toast(T("저장할 이름이 없습니다.", "There are no names to save."), "error");
  const file = Object.assign(document.createElement("a"), { download: "court_vision_names.json", href: URL.createObjectURL(new Blob([JSON.stringify({ court_vision_names: 1, teams: found }, null, 2)], { type: "application/json" })) });
  file.click();
  setTimeout(() => URL.revokeObjectURL(file.href), 10000);
}
async function load(file) {
  let said = null;
  try { said = file.size < BIGGEST ? JSON.parse(await file.text()) : null; } catch (_) { /* said below */ }
  if (said?.court_vision_names !== 1 || !said.teams || typeof said.teams !== "object") return toast(T("이름 파일이 아닙니다.", "This is not a names file."), "error");
  const { teams } = await api("/api/fives");
  let known = 0, unknown = 0;
  trying(() => {
    for (const [name, rows] of Object.entries(said.teams)) for (const [label, called] of Object.entries(rows || {})) {
      const player = Object.values(teams.find((one) => one.name === name)?.players || {}).find((each) => labelOf(each) === label);
      if (player && clean(called)) { keep(name, player, called); known += 1; } else unknown += 1;
    }
  });
  toast(T(`이름 ${known}개를 불러왔습니다.${unknown ? ` ${unknown}개는 맞는 번호가 없습니다.` : ""}`, `${known} ${known === 1 ? "name" : "names"} loaded.${unknown ? ` No matching number for ${unknown}.` : ""}`), known ? "success" : "error");
}
function drop() {
  if (!confirm(T("이 브라우저에 저장한 선수 이름을 모두 지울까요?", "Delete all player names saved in this browser?"))) return;
  trying(() => Object.keys(localStorage).filter((key) => key === KEPT || key.startsWith("cv-names-")).forEach((key) => localStorage.removeItem(key)));
}

document.addEventListener("team-stats", ({ detail }) => { team = detail; });
document.addEventListener("click", ({ target }) => {
  const id = target.closest?.("#statsPage button")?.id;
  if (id === "namesSave") save();
  else if (id === "namesLoad") $("#namesFile").click();
  else if (id === "namesDrop") drop();
});
document.addEventListener("change", ({ target }) => {
  if (target.id === "namesFile" && target.files[0]) { const [file] = target.files; target.value = ""; load(file); }
  else if (target.matches?.(".name-field") && team) trying(() => keep(team.name, team.players[target.dataset.player], target.value), true);
});
document.addEventListener("keydown", (event) => {          // Enter: on to the next player
  if (event.key !== "Enter" || event.isComposing || !event.target.matches?.(".name-field")) return;
  const fields = [...document.querySelectorAll(".name-field")], next = fields[fields.indexOf(event.target) + 1];
  next ? next.focus() : event.target.blur();
});
/* typed in a box score: the same player in the other games */
document.addEventListener("name-typed", async ({ detail: { game, shirt, name } }) => {
  const { teams } = await api("/api/fives");
  for (const one of teams) for (const player of Object.values(one.players)) if (player.shirts?.some(([id, number]) => id === game && number === shirt)) trying(() => keep(one.name, player, name));
});
window.localNames = { apply, button, field, tools, numbers, html, text, worn, footnote };
