/* Which five players did best together: under the box score of a quarter and of a whole game,
 * and on the page "Team stats" over all games (team_stats.js). app.js says with "box-shown" when a box score was drawn.
 * Who was on court is worked out on the server (pipeline/fives.py). On the shared page (SHARED) only what
 * was counted: no rating, no rank, no defences, the longest time together first. */
const $ = (selector) => document.querySelector(selector);
const { api, escapeHtml: safe, fmtTime, fmtMoment, openJob, openOnHover, quarterName, seekTo, watchGame } = window.courtWords;
const { T, signed, term, ariaSort, nextSort, work, dayOf, SHARED } = window.teamStats;
const ENOUGH_S = 120;                            // together for less than this: listed apart
const MOST = 5;                                  // rows of a team before "Show more"
const shown = { quarter: null, game: null, all: null };
const opened = new Set(), unfolded = new Set();
const closed = new Set((localStorage.getItem("cv-fives-closed") || "").split(" ").filter(Boolean));   // tables of which only the title shows
let sort = { key: SHARED ? "seconds" : "rating", down: true };         // on the page "Team stats" only
let show = localStorage.getItem("cv-fives-show") || "both";   // the players in the table of all games: numbers, names or both
let met = "", sortMet = { key: "metBalls", down: true };   // the other team's defence chosen there
const ENOUGH_BALLS = 20;                         // against a defence: fewer get no rank

const time = (seconds) => fmtTime(Math.round(seconds)).replace(/\.\d$/, "");
const keyOf = (place, row) => `${place}/${row.team}/${row.numbers.join("-")}`;
const note = (rows) => (rows.every((row) => row.clock) ? "" : `<p class="hint">${T("† 경기 시계를 읽지 못한 쿼터는 영상 시간으로 계산해 실제보다 길게 나옵니다.", "† The game clock could not be read in at least one quarter. Video time is used there, so the total is too long.")}</p>`);
const per100 = (points, balls) => (balls ? Math.round((100 * points) / balls) : "-");
const HEAD = () => [
  ["seconds", T("함께 뛴 시간", "Time together"), T("이 5명이 동시에 코트에 있었던 시간입니다. 경기 시계 기준이며, 시계가 멈춘 시간은 제외합니다.", "Game-clock time these five were on the court together. Stoppages are not counted."), "time"],
  ["balls", T("공격권", `Poss.<span class="wide"> together</span>`), T("이 5명이 함께 뛴 동안의 공격권 수입니다(공격 + 수비). 많을수록 기록을 더 믿을 수 있습니다.", "Possessions played together, on offense and defense. The more there are, the more reliable the numbers.")],
  ["scored", T("100회당 득점", "Scored per 100"), T("공격권 100회당 득점입니다(득점 ÷ 공격권 × 100). 높을수록 좋습니다.", "Points scored per 100 possessions (points ÷ possessions × 100). Higher is better.")],
  ["allowed", T("100회당 실점", "Allowed per 100"), T("상대 공격권 100회당 실점입니다. 낮을수록 좋습니다.", "Points allowed per 100 opponent possessions. Lower is better.")],
  ["plus_minus", "+/-", T("이 5명이 함께 뛴 동안의 득점에서 실점을 뺀 값입니다.", "Points scored minus points allowed while these five were on the court."), "total"],
  ["rating", T("평점", "Rating"), T("100회당 득점에서 100회당 실점을 뺀 값입니다. 공격권이 적으면 0에 가깝게 조정해, 잠깐 잘한 라인업이 1위가 되지 않게 합니다.", "Points scored minus points allowed per 100 possessions. It is pulled toward 0 when there are few possessions, so a short hot streak does not rank first.")]].filter(([key]) => !SHARED || key !== "rating");
const VALUE = {
  metBalls: (row) => row.versus[met][0], metPoints: (row) => row.versus[met][1], metScored: (row) => (row.versus[met][0] ? row.versus[met][1] / row.versus[met][0] : null),
  seconds: (row) => row.seconds, balls: (row) => row.possessions + row.defended, plus_minus: (row) => row.plus_minus, rating: (row) => row.rating,
  scored: (row) => (row.possessions ? row.points / row.possessions : null), allowed: (row) => (row.defended ? row.against / row.defended : null) };
/* Rows with nothing to compare stay last. */
const inOrder = (rows, by = sort) => [...rows].sort((a, b) => { const [one, two] = [a, b].map(VALUE[by.key]); return (one == null) - (two == null) || (by.down ? two - one : one - two); });
const DEFENCE = () => ({ zone: T("지역방어", "Zone"), man: T("대인방어", "Man-to-man"), unsure: T("확실하지 않음", "Not sure") });
const metLine = (row) => {
  const met = Object.entries(DEFENCE()).filter(([kind]) => row.versus?.[kind][0]);
  return !met.length ? "" : `<span class="work-label">${T("상대 수비", "Opponent defense")}</span><span class="work-sum">${met.map(([kind, label]) => { const [balls, points] = row.versus[kind];
    return `<span class="work-step">${label}: ${T(`공격권 ${balls}회, ${points}점`, `${points} ${points === 1 ? "point" : "points"} in ${balls} ${balls === 1 ? "possession" : "possessions"}`)}</span>`; }).join("")}</span>`;
};
const STEADY = 100;                              // as in pipeline/fives.py
function ratingOf(row, rows) {
  if (row.rating == null) return "";
  const sum = (key) => rows.reduce((total, each) => total + each[key], 0);
  const usual = (100 * (sum("points") + sum("against"))) / (sum("possessions") + sum("defended"));
  const side = (points, balls) => (points + usual) / (balls + STEADY) * 100, one = side(row.points, row.possessions).toFixed(2), two = side(row.against, row.defended).toFixed(2);
  const sumOf = (points, balls, result) => `(${points} + ${usual.toFixed(1)}) ÷ (${balls} + ${STEADY}) × 100 = ${result}`;
  return `<span class="work-label">${T("평점", "Rating")}</span><span class="work-sum">${T(`공격권이 적으면 운이 크게 작용하므로, 공격과 수비에 팀 평균(100회당 ${usual.toFixed(1)}점)으로 뛴 공격권 ${STEADY}회를 더해 다시 계산합니다.`,
    `A few possessions can be luck, so ${STEADY} possessions at the team's average (${usual.toFixed(1)} points per 100) are added on each end:`)}
    <span class="work-step">${T("팀 평균", "Average")}: ${T(`득점 ${sum("points")} + 실점 ${sum("against")}, 공격권 ${sum("possessions")} + ${sum("defended")}회`, `${sum("points")} scored + ${sum("against")} allowed in ${sum("possessions")} + ${sum("defended")} possessions`)}, ${sum("points") + sum("against")} ÷ ${sum("possessions") + sum("defended")} × 100 = ${usual.toFixed(1)}</span>
    <span class="work-step">${T("득점", "Scored")}: ${sumOf(row.points, row.possessions, one)}</span><span class="work-step">${T("실점", "Allowed")}: ${sumOf(row.against, row.defended, two)}</span><span class="work-step">${one} − ${two} = ${signed((one - two).toFixed(2))}, ${T("반올림하여", "rounded")} ${signed(row.rating.toFixed(1))}</span></span>`;
}

/* The games behind the time together. The times shown add up to the time shown in the row. */
function gamesOf(row) {
  if (!row.games?.length) return "";
  let sofar = 0;
  const line = (name, quarters, seconds, one, is = "") => `<tr${is}><td class="name">${name}</td><td class="when">${quarters}</td><td>${time(seconds)}${one.clock ? "" : "†"}</td><td>${one.possessions + one.defended}</td><td>${one.points} : ${one.against}</td><td>${signed(one.plus_minus)}</td></tr>`;
  const lines = row.games.map((one) => {
    const before = Math.round(sofar); sofar += one.seconds;
    const name = `${dayOf(one.date)} <span translate="no">vs ${safe(one.opponent)}</span>`;
    return line(one.id ? `<button class="five" type="button" data-game="${safe(one.id)}">${name}</button>` : `<span class="five">${name}</span>`, one.quarters.map((quarter) => `${quarter}Q`).join(", "), Math.round(sofar) - before, one);
  });
  return `<table class="stat-table five-games"><thead><tr><th class="name">${T("함께 뛴 경기", "Games together")}</th><th class="when">${T("쿼터", "Quarters")}</th><th>${T("시간", "Time")}</th><th>${T("공격권", "Poss.")}</th><th>${T("득점 : 실점", "Score")}</th><th>+/-</th></tr></thead><tbody>${lines.join("")}${
    row.games.length > 1 ? line(T("합계", "Total"), "", row.seconds, row, ' class="sum"') : ""}</tbody></table>`;
}

const HOVER = () => T("항목 이름에 마우스를 올리면 설명이 나옵니다.", "Hover over a column heading for a description.");
/* Behind the question mark: only what the headings do not explain themselves (HEAD). */
const ABOUT = (place) => [
  T("출전 선수: 영상에서 읽은 등번호로 확인합니다.", "Players on court: identified by the jersey numbers in the video."),
  T("득점과 공격권: 당시 코트에 있던 5명의 기록으로 계산합니다.", "Points and possessions: credited to the five on the court at the time."),
  ...(SHARED ? [] : [
    T("상대 수비: 확실한 경우에만 지역방어와 대인방어로 구분합니다.", "Opponent defense: labeled zone or man-to-man only when it is clear."),
    T("순위: 2분 이상 함께 뛴 라인업을 평점순으로 매깁니다.", "Rank: by rating, for lineups with at least 2 minutes together.")]),
  ...(place !== "all" ? [] : SHARED ? [] : [T("선수: 등번호가 바뀌어도 이름이 같으면 기록을 합칩니다.", "Players: tracked by name, even when the jersey number changes.")]),
  SHARED ? T("등번호를 잘못 읽은 경우 실제 기록과 다를 수 있습니다. 최근 수정 사항은 아직 반영되지 않았습니다.", "Stats may be off if a jersey number was misread. Recent corrections are not included yet.")
    : T("등번호를 잘못 읽었거나 득점을 놓친 경우 실제 기록과 다를 수 있습니다.", "Stats may be off if a jersey number was misread or a basket was missed.")];

function heading(place) {
  const open = !closed.has(place), title = SHARED ? T("라인업", "Lineups") : T("베스트 라인업", "Best lineups");
  return `<div class="fives-head"><h2>${place === "all" ? title : `<button type="button" data-closed="${place}" aria-expanded="${open}">${title}</button>`}</h2>
    <span class="info" tabindex="0" role="button" aria-label="${T("라인업 계산 방법", "How the stats are calculated")}">?<span class="info-tip" role="tooltip">
      <b>${T("어떻게 계산하나요?", "How are these stats calculated?")}</b>${ABOUT(place).map((line) => `<span>${line}</span>`).join("")}</span></span></div>`;
}

function fill(box, place, html, above = "") {
  box.innerHTML = above + heading(place) + (place !== "all" && closed.has(place) ? "" : html);
  openOnHover(box.querySelector(".info"));
}

function rowOf(place, row, names, rank, rows) {
  const key = keyOf(place, row), open = opened.has(key);
  const five = row.people || row.numbers.map((number) => { const name = names[`${row.team}-${number}`]; return `<span${name ? ` title="${safe(name)}"` : ""}>#${number}</span>`; }).join(" ");
  const parts = open && row.stints ? row.stints.map((part) => `<li><button class="btn ghost small" type="button" data-at="${part.start}" data-quarter="${safe(part.quarter)}">▶ ${
    place === "game" ? `${quarterName(part.quarter)} ` : ""}${place === "game" ? fmtMoment(part.start, part.quarter) : fmtMoment(part.start)}</button>
    <span>${T(`${time(part.seconds)} 동안 득점 ${part.points}, 실점 ${part.against}, 공격 ${part.possessions}회, 수비 ${part.defended}회`, `${time(part.seconds)} together, ${part.points} scored, ${part.against} allowed, ${part.possessions} possessions on offense and ${part.defended} on defense`)}</span></li>`).join("") : "";
  return `<tr><td class="name" translate="no"><span class="rank">${rank}</span><button class="five" type="button" data-five="${safe(key)}" aria-expanded="${open}">${five}</button></td>
    <td class="time">${time(row.seconds)}${row.clock ? "" : "†"}</td><td title="${T(`공격 ${row.possessions}, 수비 ${row.defended}`, `${row.possessions} on offense, ${row.defended} on defense`)}">${row.possessions + row.defended}</td><td title="${T(`득점 ${row.points}`, `${row.points} scored`)}">${per100(row.points, row.possessions)}</td><td title="${T(`실점 ${row.against}`, `${row.against} allowed`)}">${per100(row.against, row.defended)}</td><td class="total">${signed(row.plus_minus)}</td>${SHARED ? "" : `<td>${row.rating == null ? "-" : signed(row.rating.toFixed(1))}</td>`}</tr>${
    open ? `<tr class="who-row"><td colspan="7">${work(row, ratingOf(row, rows) + metLine(row))}${gamesOf(row)}${parts ? `<ul class="who-list">${parts}</ul>` : ""}</td></tr>` : ""}`;
}

function table(place, groups, names) {
  const most = place === "all" ? 2 * MOST : MOST, now = place === "all" ? sort : null;
  return `<div class="table-scroll"><table class="stat-table fives-table"><tbody>${groups.map(({ id, title, dot, rows }) => {
    const from = SHARED && place !== "all" ? 0 : ENOUGH_S, enough = rows.filter((row) => row.seconds >= from), short = rows.filter((row) => row.seconds < from);
    const all = `${place}/${id}`, brief = `${all}/short`, more = enough.length - most, rank = new Map(enough.map((row, index) => [row, index + 1]));
    const listed = now ? inOrder(enough) : enough;
    const draw = (some) => some.map((row) => rowOf(place, row, names, SHARED ? "" : rank.get(row) || "", rows)).join("");
    const button = (fold, label, less) => `<tr><td class="none" colspan="7"><button class="btn ghost small" type="button" data-fold="${safe(fold)}" aria-expanded="${unfolded.has(fold)}">${unfolded.has(fold) ? less : label}</button></td></tr>`;
    return `<tr class="team-head"><th class="name">${dot ? `<i class="team-dot ${dot}"></i>` : ""}<span translate="no">${safe(title)}</span></th>${HEAD().map(([key, label, help, kind]) => `<th${kind ? ` class="${kind}"` : ""}${ariaSort(key, now)}>${term(label, help, now ? key : "", now)}</th>`).join("")}</tr>${
      rows.length ? "" : `<tr><td class="none" colspan="7">${T("등번호를 확인한 선수가 5명 미만이라 기록이 없습니다.", "Not available: fewer than five jersey numbers were read.")}</td></tr>`}${
      draw(unfolded.has(all) ? listed : listed.slice(0, most))}${more > 0 ? button(all, T(`${more}개 더 보기`, `Show ${more} more`), T("간단히 보기", "Show fewer")) : ""}${
      short.length ? button(brief, T(`2분 미만 라인업 ${short.length}개 보기`, `Show ${short.length} ${short.length === 1 ? "lineup" : "lineups"} under 2 minutes`), T("2분 미만 라인업 숨기기", "Hide lineups under 2 minutes")) : ""}${
      unfolded.has(brief) ? draw(now ? inOrder(short) : short) : ""}`;
  }).join("")}</tbody></table></div>`;
}

function drawBox(place) {
  const box = $(place === "quarter" ? "#quarterFives" : "#gameFives"), have = shown[place];
  if (!have) { box.innerHTML = ""; return; }
  const { rows, order, teams, players } = have;
  const names = Object.fromEntries(players.filter((player) => player.jersey_number != null && player.name !== `#${player.jersey_number}`).map((player) => [`${player.team}-${player.jersey_number}`, player.name]));
  fill(box, place, `${
    table(place, order.map((side) => ({ id: side, title: teams[side], dot: side, rows: rows.filter((row) => row.team === side) })), names)}${note(rows)}<p class="hint">${SHARED ? T("라인업을 누르면 계산 과정을 볼 수 있습니다.", "Select a lineup to see how its stats were calculated.") : T("라인업을 누르면 계산 과정과 함께 뛴 장면을 볼 수 있습니다.", "Select a lineup to see how its stats were calculated and watch its time on the court.")} ${HOVER()}</p>`);
}

/* The players of a row on the first page: names, since numbers change from game to game. */
function peopleOf(players) {
  const other = players.find((player) => !player.name)?.against;
  return `<span class="people">${players.map((player) => `<span title="${show === "numbers" && player.name ? `${safe(player.name)}, ` : ""}${window.localNames.worn(player)}">${window.localNames.html(player, show)}</span>`).join(" ")}${
    other ? ` <small>vs ${safe(other)}</small>` : ""}</span>`;
}

/* Numbers nobody gave a name: the same players may be in the table twice. */
function nameless({ players, games }) {
  const open = new Map();
  for (const { name, game, against, worn } of Object.values(players)) if (!name) open.set(game, { against, numbers: [...(open.get(game)?.numbers || []), ...worn] });
  if (games < 2 || !open.size) return "";
  return `<p class="hint">${T("이름이 없는 선수의 기록은 경기별로 따로 계산합니다. 경기를 열어 이름을 입력하면 합쳐집니다.", "Players without a name are counted separately in each game. Open the game and enter their names to combine them.")}</p>
    <ul class="who-list nameless">${[...open].map(([game, { against, numbers }]) => `<li><button class="btn ghost small" type="button" data-game="${safe(game)}">vs <span translate="no">${safe(against)}</span></button> <span>${
      numbers.sort((one, two) => one - two).map((number) => `#${number}`).join(" ")}</span></li>`).join("")}</ul>`;
}

/* Above the table: what it shows, and how the players are written. */
const lead = () => `<p class="hint fives-about">${T("같은 5명이 함께 뛰는 동안 팀이 올린 기록입니다.", "How the team performed with each five-player lineup on the court.")}</p>`;
const showTabs = () => `<div class="g-sort"><span>${T("선수 표시", "Show players as")}</span><div class="tabs segmented show-tabs" role="group">${
  [["numbers", T("번호", "Numbers")], ["names", T("이름", "Names")], ["both", T("번호 + 이름", "Numbers + names")]].map(([kind, label]) => `<button class="tab${kind === show ? " active" : ""}" type="button" data-show="${kind}" aria-pressed="${kind === show}">${label}</button>`).join("")}</div></div>`;
const footnote = (one) => window.localNames.footnote(Object.entries(one.players).filter(([key]) => !one.here || one.here.has(key)).map(([, player]) => player).filter((player) => show !== "names" || !(SHARED ? player.called : player.name)));

function drawAll() {
  const box = $("#stats-fives"), one = shown.all;
  if (!one) { box.innerHTML = ""; return; }
  if (!one.games) { box.innerHTML = `<p class="hint">${T("경기를 하나 이상 선택하세요.", "Select at least one game.")}</p>`; return; }
  const rows = one.fives.map((row) => ({ ...row, team: "all", numbers: row.players, people: peopleOf(row.players.map((key) => one.players[key])) }));
  if (SHARED) return fill(box, "all", `${lead()}<div class="g-tools met-pick">${showTabs()}</div>${table("all", [{ id: one.name, title: one.name, rows }], {})}${footnote(one)}${note(rows)}<p class="hint">${T("라인업을 누르면 경기별 기록과 계산 과정을, 항목 이름을 누르면 정렬된 기록을 볼 수 있습니다.", "Select a lineup to see its games and how its stats were calculated, or a column heading to sort.")} ${HOVER()} ${T("선수 이름은 '슛 위치' 탭에서 입력할 수 있습니다.", "Add player names in the Shot profiles tab.")}</p>`);
  const note100 = T("공격권 100회당 득점입니다(득점 ÷ 공격권 × 100).", "Points scored per 100 possessions (points ÷ possessions × 100).");
  const facts = one.styles.defences, label = DEFENCE();
  const verdict = !facts.enough ? T(`수비별로 공격권이 ${ENOUGH_BALLS}회 이상 쌓여야 비교할 수 있습니다.`, `A comparison needs at least ${ENOUGH_BALLS} possessions against each defense.`)
    : facts.differ ? T("지역방어와 대인방어를 상대할 때의 득점 차이가 뚜렷합니다.", "The scoring difference between zone and man-to-man is larger than chance alone would explain.")
      : T("아직 기록이 적어 어느 수비를 상대로 더 강한지 판단하기 어렵습니다.", "There is not enough data yet to say which defense the team scores better against.");
  const most = Math.max(1, ...facts.rows.map((row) => row.scored || 0));
  const summary = `<h2 class="met-title">${T("상대 수비별 팀 득점", "Team scoring by opponent defense")}</h2><p class="hint fives-about">${T("상대 수비 유형별로 팀이 얼마나 득점했는지 보여 줍니다.", "How well the team scores against each type of defense.")}</p><div class="table-scroll"><table class="stat-table fives-table met-table"><tbody><tr class="team-head"><th class="name">${T("상대 수비", "Opponent defense")}</th>
    <th>${term(T("공격권", "Poss."), T("이 수비를 상대한 공격권 수입니다.", "Offensive possessions against this defense."))}</th><th>${T("득점", "Points")}</th><th>${term(T("100회당 득점", "Scored per 100"), note100)}</th>
    <th>${term(T("오차", "Margin"), T("실제 값이 이 범위 안에 있을 가능성이 약 90%입니다. 기록이 쌓일수록 줄어듭니다.", "The true value is within this range about 90% of the time. It shrinks as possessions add up."))}</th><th class="mix-cell"></th></tr>${facts.rows.map((row) => `<tr><td class="name">${label[row.defence]}</td><td>${row.possessions}</td><td>${row.points}</td><td>${row.scored ?? "-"}</td><td>${row.possessions ? `± ${row.margin}` : "-"}</td>
    <td class="mix-cell"><i class="work-bar"><i style="width:${(100 * (row.scored || 0)) / most}%"></i></i></td></tr>`).join("")}</tbody></table></div><p class="hint">${verdict}</p>`;
  const pick = `${lead()}<div class="g-tools met-pick"><div class="g-sort"><label for="metDefence">${T("상대 수비", "Opponent defense")}</label><select id="metDefence">${[["", T("전체", "All")], ["zone", label.zone], ["man", label.man]].map(([kind, text]) => `<option value="${kind}"${kind === met ? " selected" : ""}>${text}</option>`).join("")}</select></div>${showTabs()}</div>`;
  if (met) return fill(box, "all", `${pick}${metTable(one, rows, note100)}${footnote(one)}`, summary);
  fill(box, "all", `${pick}${table("all", [{ id: one.name, title: one.name, rows }], {})}${footnote(one)}${note(rows)}<p class="hint">${T("라인업을 누르면 계산 과정을, 항목 이름을 누르면 정렬된 기록을 볼 수 있습니다. 왼쪽 숫자는 평점 순위입니다.", "Select a lineup to see how its stats were calculated, or a column heading to sort. The number on the left is the rank by rating.")} ${HOVER()}</p>${nameless(one)}`, summary);
}
/* The same groups against one defence only. What they allow does not depend on it, so there is no rating. */
function metTable(one, rows, note100) {
  const some = inOrder(rows.filter((row) => row.versus[met][0]), sortMet), enough = some.filter((row) => row.versus[met][0] >= ENOUGH_BALLS);
  const few = some.filter((row) => row.versus[met][0] < ENOUGH_BALLS);     // one lucky shot is 300 per 100: no order by that
  const rank = new Map(inOrder(enough, { key: "metScored", down: true }).map((row, index) => [row, index + 1]));
  const listed = [...enough, ...(sortMet.key === "metScored" ? inOrder(few, { key: "metBalls", down: true }) : few)], fold = `met/${met}`, more = listed.length - 2 * MOST;
  const head = [["metBalls", T("공격권", "Poss."), T("이 5명이 이 수비를 상대한 공격권 수입니다.", "Offensive possessions these five played against this defense.")], ["metPoints", T("득점", "Points"), T("이 수비를 상대로 올린 득점입니다.", "Points scored against this defense.")], ["metScored", T("100회당 득점", "Scored per 100"), note100]];
  const line = (row) => { const [balls, points] = row.versus[met];
    return `<tr><td class="name" translate="no"><span class="rank">${rank.get(row) || ""}</span><span class="five">${row.people}</span></td><td>${balls}</td><td>${points}</td><td title="${points} ÷ ${balls} × 100">${per100(points, balls)}</td></tr>`; };
  return `<div class="table-scroll"><table class="stat-table fives-table"><tbody><tr class="team-head"><th class="name" translate="no">${safe(one.name)}</th>${head.map(([key, label, help]) => `<th${ariaSort(key, sortMet)}>${term(label, help, key, sortMet)}</th>`).join("")}</tr>${
    (unfolded.has(fold) ? listed : listed.slice(0, 2 * MOST)).map(line).join("")}${listed.length ? "" : `<tr><td class="none" colspan="4">${T("이 수비를 상대로 한 공격이 아직 없습니다.", "No possessions against this defense yet.")}</td></tr>`}${
    more > 0 ? `<tr><td class="none" colspan="4"><button class="btn ghost small" type="button" data-fold="${fold}" aria-expanded="${unfolded.has(fold)}">${unfolded.has(fold) ? T("간단히 보기", "Show fewer") : T(`${more}개 더 보기`, `Show ${more} more`)}</button></td></tr>` : ""}</tbody></table></div>
    <p class="hint">${enough.length ? T(`공격권 ${ENOUGH_BALLS}회 미만인 라인업은 순위 없이 아래에 표시합니다.`, `Lineups with fewer than ${ENOUGH_BALLS} possessions are listed last, without a rank.`) : T(`아직 이 수비를 상대로 공격권 ${ENOUGH_BALLS}회를 채운 라인업이 없어 순위를 매기지 않습니다.`, `No lineup has reached ${ENOUGH_BALLS} possessions against this defense yet, so there is no ranking.`)} ${
      T("실점은 상대 수비와 관련이 없어 실점과 평점은 표시하지 않습니다.", "Points allowed do not depend on the opponent's defense, so they and the rating are not shown.")}</p>`;
}
document.addEventListener("team-stats", ({ detail }) => { shown.all = detail; drawAll(); });

document.addEventListener("box-shown", async ({ detail }) => {
  const { place, id } = detail;
  if (shown[place]?.id !== id) { shown[place] = null; drawBox(place); }
  const asked = (detail.asked = {});
  shown[`${place}Asked`] = asked;
  try {
    const { fives } = await api(`/api/jobs/${id}/fives`);
    if (shown[`${place}Asked`] !== asked) return;   // another quarter, or a later correction
    shown[place] = { ...detail, rows: fives };
    if (place === "quarter") document.dispatchEvent(new CustomEvent("fives-known", { detail: { id, rows: fives } }));   // app.js lists the substitutions
  } catch (_) { if (shown[`${place}Asked`] === asked) shown[place] = null; }
  drawBox(place);
});

for (const place of ["quarter", "game"]) {
  $(`#${place}Fives`).addEventListener("click", ({ target }) => {
    const five = target.closest("[data-five]"), fold = target.closest("[data-fold]"), at = target.closest("[data-at]");
    if (at) return place === "game" ? watchGame(at.dataset.quarter, Number(at.dataset.at)) : seekTo(Number(at.dataset.at));
    toggle(five, opened, "five", () => drawBox(place)) || toggle(fold, unfolded, "fold", () => drawBox(place)) || collapse(target, () => drawBox(place));
  });
}
function toggle(button, set, kind, draw) {
  if (!button) return false;
  const key = button.dataset[kind];
  if (!set.delete(key)) set.add(key);
  draw();
  [...document.querySelectorAll(`[data-${kind}]`)].find((each) => each.dataset[kind] === key)?.focus({ preventScroll: kind !== "fold" });   // a long list that got short: stay with it
  return true;
}
function collapse(target, draw) {
  if (toggle(target.closest("[data-closed]"), closed, "closed", draw)) localStorage.setItem("cv-fives-closed", [...closed].join(" "));
}
$("#stats-fives").addEventListener("click", ({ target }) => {
  const as = target.closest("[data-show]");
  if (as) { show = as.dataset.show; localStorage.setItem("cv-fives-show", show); drawAll(); $(`#stats-fives [data-show="${show}"]`).focus({ preventScroll: true }); return; }
  const game = target.closest("[data-game]"), head = target.closest("[data-sort]");
  if (game) return openJob(game.dataset.game);
  if (head && met) { sortMet = nextSort(sortMet, head.dataset.sort); drawAll(); return $(`#stats-fives [data-sort="${sortMet.key}"]`).focus({ preventScroll: true }); }
  if (head) { sort = nextSort(sort, head.dataset.sort, ["allowed"]); drawAll(); return $(`#stats-fives [data-sort="${sort.key}"]`).focus({ preventScroll: true }); }
  return toggle(target.closest("[data-five]"), opened, "five", drawAll) || toggle(target.closest("[data-fold]"), unfolded, "fold", drawAll);
});
$("#stats-fives").addEventListener("change", ({ target }) => { if (target.id === "metDefence") { met = target.value; drawAll(); $("#metDefence").focus({ preventScroll: true }); } });
document.addEventListener("language", () => { drawBox("quarter"); drawBox("game"); });
