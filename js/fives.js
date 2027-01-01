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
let met = "", sortMet = { key: "metBalls", down: true };   // the other team's defence chosen there
const ENOUGH_BALLS = 20;                         // against a defence: fewer get no rank

const time = (seconds) => fmtTime(Math.round(seconds)).replace(/\.\d$/, "");
const keyOf = (place, row) => `${place}/${row.team}/${row.numbers.join("-")}`;
const note = (rows) => (rows.every((row) => row.clock) ? "" : `<p class="hint">${T("* 점수판의 경기 시계를 읽지 못한 쿼터는 영상 시간으로 계산해 실제보다 깁니다.", "* Includes a quarter whose game clock could not be read. Video time is used there, so it is too long.")}</p>`);
const per100 = (points, balls) => (balls ? Math.round((100 * points) / balls) : "-");
const HEAD = () => [
  ["seconds", T("함께 뛴 시간", "Time together"), T("점수판의 경기 시계로 잰, 이 5명이 함께 뛴 시간입니다. 시계가 멈춘 동안은 빠집니다.", "Time these five were on court together, by the game clock on the scoreboard. Stopped time is left out."), "time"],
  ["balls", T("함께한 공격권", `Poss.<span class="wide"> together</span>`), T("이 5명이 함께 뛴 공격권 수입니다. 우리 공격과 상대 공격을 합친 값으로, 많을수록 평점을 더 믿을 수 있습니다.", "Possessions these five played together, their own and the other team's. The more there are, the more the rating can be trusted.")],
  ["scored", T("100회당 득점", "Scored per 100"), T("우리 공격권 100회당 넣은 점수입니다. 득점 ÷ 공격권 × 100으로 계산하며, 높을수록 공격이 좋습니다.", "Points scored in 100 of their own possessions: points ÷ possessions × 100. Higher is better offense.")],
  ["allowed", T("100회당 실점", "Allowed per 100"), T("상대 공격권 100회당 내준 점수입니다. 낮을수록 수비가 좋습니다.", "Points given up in 100 possessions of the other team. Lower is better defense.")],
  ["plus_minus", "+/-", T("함께 뛴 동안의 득점에서 실점을 뺀 값입니다.", "Points scored minus points allowed while these five were on court."), "total"],
  ["rating", T("평점", "Rating"), T("100회당 득점에서 100회당 실점을 뺀 값을, 공격권이 적을 때는 0에 가깝게 보정한 점수입니다. 짧게 잘한 조합이 운으로 1위가 되는 것을 막습니다.", "Scored minus allowed per 100, kept close to 0 while there are few possessions. This way a short lucky spell does not rank first.")]].filter(([key]) => !SHARED || key !== "rating");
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
    <span class="work-step">${T("팀 평균", "Average")}: ${T(`이 팀의 모든 경기에서 득점 ${sum("points")} + 실점 ${sum("against")}, 공격권 ${sum("possessions")} + ${sum("defended")}회`, `all games of this team, ${sum("points")} scored + ${sum("against")} allowed in ${sum("possessions")} + ${sum("defended")} possessions`)}, ${sum("points") + sum("against")} ÷ ${sum("possessions") + sum("defended")} × 100 = ${usual.toFixed(1)}</span>
    <span class="work-step">${T("득점", "Scored")}: ${sumOf(row.points, row.possessions, one)}</span><span class="work-step">${T("실점", "Allowed")}: ${sumOf(row.against, row.defended, two)}</span><span class="work-step">${one} − ${two} = ${signed((one - two).toFixed(2))}, ${T("반올림하여", "rounded")} ${signed(row.rating.toFixed(1))}</span></span>`;
}

/* The games behind the time together. The times shown add up to the time shown in the row. */
function gamesOf(row) {
  if (!row.games?.length) return "";
  let sofar = 0;
  const line = (name, quarters, seconds, one, is = "") => `<tr${is}><td class="name">${name}</td><td class="when">${quarters}</td><td>${time(seconds)}${one.clock ? "" : "*"}</td><td>${one.possessions + one.defended}</td><td>${one.points} : ${one.against}</td><td>${signed(one.plus_minus)}</td></tr>`;
  const lines = row.games.map((one) => {
    const before = Math.round(sofar); sofar += one.seconds;
    const name = `${dayOf(one.date)} <span translate="no">vs ${safe(one.opponent)}</span>`;
    return line(one.id ? `<button class="five" type="button" data-game="${safe(one.id)}">${name}</button>` : `<span class="five">${name}</span>`, one.quarters.map((quarter) => `${quarter}Q`).join(", "), Math.round(sofar) - before, one);
  });
  return `<table class="stat-table five-games"><thead><tr><th class="name">${T("함께 뛴 경기", "Games together")}</th><th class="when">${T("쿼터", "Quarters")}</th><th>${T("시간", "Time")}</th><th>${T("공격권", "Poss.")}</th><th>${T("득점 : 실점", "Score")}</th><th>+/-</th></tr></thead><tbody>${lines.join("")}${
    row.games.length > 1 ? line(T("합계", "Total"), "", row.seconds, row, ' class="sum"') : ""}</tbody></table>`;
}

const ABOUT_SHARED = (place) => [
  T("코트 위 5명: 영상에서 읽은 등번호로 정합니다. 번호를 잘못 읽었으면 결과가 달라집니다.", "Who is on court comes from the shirt numbers read in the video. A wrongly read number changes the result."),
  T("함께 뛴 시간: 점수판의 경기 시계로 잰 시간이며, 시계가 멈춘 동안은 빠집니다.", "Time together: measured with the game clock on the scoreboard, without stoppages."),
  T("득점과 공격권: 득점은 들어간 순간, 공격권은 끝나는 순간 코트에 있던 5명에게 기록됩니다.", "Points count for the five on court when they are scored, a possession for the five on court when it ends."),
  ...(place === "all" ? [T("선수: 경기마다 번호가 바뀐 선수는 입은 번호를 모두 보여 줍니다. 굵은 번호는 가장 많은 쿼터에서 입은 번호입니다.", "Players who wore several numbers are shown with all of them. The bold one was worn in the most quarters.")] : []),
  T("페이지를 올린 뒤에 한 수정은 아직 반영되지 않습니다.", "Corrections made since this page was published are not included yet.")];
const ABOUT = (place) => (SHARED ? ABOUT_SHARED(place) : [
  T("코트 위 5명: 쿼터 전체를 보고, 영상에 보인 등번호와 가장 잘 맞는 5명을 찾습니다. 선수가 잠시 화면 밖에 있는 것은 교체로 보지 않습니다.",
    "Who is on court: the app looks at the whole quarter and finds the five shirt numbers that best match who was seen. A player who is out of the picture for a short time is not taken as substituted."),
  T("함께 뛴 시간: 점수판의 경기 시계로 잰 시간이며, 시계가 멈춘 동안은 빠집니다.",
    "Time together: measured with the game clock on the scoreboard. Time while the clock is stopped is left out."),
  T("득점과 실점: 골이나 자유투가 들어간 순간 코트에 있던 5명에게 기록됩니다. 공격권은 끝나는 순간 코트에 있던 5명에게 기록되며, 함께한 공격권은 공격과 수비를 합친 수입니다.",
    "Points: a basket or free throw counts for the five on court when it goes in. A possession counts for the five on court when it ends. Poss. together is the number of possessions on both ends."),
  T("상대 수비: 수비수가 상대 선수를 따라 움직이는지로 지역방어와 대인방어를 구분합니다. 확실하지 않으면 추측하지 않습니다. 직접 알려주신 쿼터와 비교하면 확실하다고 한 것 10개 중 9개쯤 맞았습니다.",
    "Opponent defense: told apart by whether defenders move with their opponents. Where it is not clear, the app does not guess. In quarters you named, about 9 of 10 clear answers were right."),
  T("평점: 공격권 100회당 득점에서 100회당 실점을 뺀 값입니다. 공격권이 적으면 운의 영향이 크므로 0에 가깝게 보정하고, 많아질수록 실제 기록을 따릅니다.",
    "Rating: points scored minus points allowed, each per 100 possessions. Few possessions can be luck, so the rating starts at 0 and follows the group's own results as possessions add up."),
  T("순위: 평점이 높은 순서입니다. 함께 뛴 시간이 2분 미만이면 순위를 매기지 않습니다.",
    "Rank: highest rating first. Groups with under 2 minutes together get no rank."),
  ...(place === "all" ? [T("선수: 경기마다 등번호가 달라도 이름이 같으면 같은 선수로 봅니다. 이름이 없는 번호는 그 경기 안에서만 집계합니다.",
    "Players: matched by name, so a player may wear another number in another game. A number without a name is counted within its own game only.")] : []),
  T("등번호를 잘못 읽었거나 빠진 득점이 있으면 결과가 달라집니다. 직접 수정한 내용은 반영됩니다.",
    "A wrongly read shirt number or a missed basket changes the result. Your corrections are included.")]);

function heading(place) {
  const open = !closed.has(place), title = SHARED ? T("함께 뛴 5명", "Five-player groups") : T("베스트 5인 조합", "Best five-player groups");
  return `<div class="fives-head"><h2>${place === "all" ? title : `<button type="button" data-closed="${place}" aria-expanded="${open}">${title}</button>`}</h2>
    <span class="info" tabindex="0" role="button" aria-label="${T("5인 조합 계산 방법", "How the groups are worked out")}">?<span class="info-tip" role="tooltip">
      <b>${T("어떻게 계산하나요?", "How are the groups worked out?")}</b>${ABOUT(place).map((line) => `<span>${line}</span>`).join("")}</span></span></div>`;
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
    <span>${T(`${time(part.seconds)} 동안 득점 ${part.points}, 실점 ${part.against}, 공격 ${part.possessions}회, 수비 ${part.defended}회`, `${time(part.seconds)} together, ${part.points} scored, ${part.against} allowed, ${part.possessions} attacking and ${part.defended} defending possessions`)}</span></li>`).join("") : "";
  return `<tr><td class="name" translate="no"><span class="rank">${rank}</span><button class="five" type="button" data-five="${safe(key)}" aria-expanded="${open}">${five}</button></td>
    <td class="time">${time(row.seconds)}${row.clock ? "" : "*"}</td><td title="${T(`공격 ${row.possessions}, 수비 ${row.defended}`, `${row.possessions} attacking, ${row.defended} defending`)}">${row.possessions + row.defended}</td><td title="${T(`득점 ${row.points}`, `${row.points} scored`)}">${per100(row.points, row.possessions)}</td><td title="${T(`실점 ${row.against}`, `${row.against} allowed`)}">${per100(row.against, row.defended)}</td><td class="total">${signed(row.plus_minus)}</td>${SHARED ? "" : `<td>${row.rating == null ? "-" : signed(row.rating.toFixed(1))}</td>`}</tr>${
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
      rows.length ? "" : `<tr><td class="none" colspan="7">${T("등번호를 5명 이상 읽지 못해 알 수 없습니다.", "Not known: fewer than five shirt numbers were read.")}</td></tr>`}${
      draw(unfolded.has(all) ? listed : listed.slice(0, most))}${more > 0 ? button(all, T(`${more}개 더 보기`, `Show ${more} more`), T("간단히 보기", "Show fewer")) : ""}${
      short.length ? button(brief, T(`2분 미만 조합 ${short.length}개 보기`, `Show ${short.length} ${short.length === 1 ? "group" : "groups"} under 2 minutes`), T("2분 미만 조합 숨기기", "Hide groups under 2 minutes")) : ""}${
      unfolded.has(brief) ? draw(now ? inOrder(short) : short) : ""}`;
  }).join("")}</tbody></table></div>`;
}

function drawBox(place) {
  const box = $(place === "quarter" ? "#quarterFives" : "#gameFives"), have = shown[place];
  if (!have) { box.innerHTML = ""; return; }
  const { rows, order, teams, players } = have;
  const names = Object.fromEntries(players.filter((player) => player.jersey_number != null && player.name !== `#${player.jersey_number}`).map((player) => [`${player.team}-${player.jersey_number}`, player.name]));
  fill(box, place, `${
    table(place, order.map((side) => ({ id: side, title: teams[side], dot: side, rows: rows.filter((row) => row.team === side) })), names)}${note(rows)}<p class="hint">${SHARED ? T("조합을 누르면 계산 과정이 보입니다.", "Select a group to see how its numbers were worked out.") : T("조합을 누르면 계산 과정과 함께 뛴 장면이 보입니다.", "Select a group to see how its numbers were worked out and when it played.")}</p>`);
}

/* The players of a row on the first page: names, since numbers change from game to game. */
function peopleOf(players) {
  const other = players.find((player) => !player.name)?.against;
  return `<span class="people">${players.map((player) => `<span title="${window.localNames.worn(player)}">${window.localNames.html(player)}</span>`).join(" ")}${
    other ? ` <small>vs ${safe(other)}</small>` : ""}</span>`;
}

/* Numbers nobody gave a name: the same players may be in the table twice. */
function nameless({ players, games }) {
  const open = new Map();
  for (const { name, game, against, worn } of Object.values(players)) if (!name) open.set(game, { against, numbers: [...(open.get(game)?.numbers || []), ...worn] });
  if (games < 2 || !open.size) return "";
  return `<p class="hint">${T("이름이 없는 번호는 다른 경기 기록과 합치지 않았습니다. 경기를 열어 이름을 입력하면 합쳐집니다.", "Numbers without a name are not added to other games. Open the game and enter the names to add them.")}</p>
    <ul class="who-list nameless">${[...open].map(([game, { against, numbers }]) => `<li><button class="btn ghost small" type="button" data-game="${safe(game)}">vs <span translate="no">${safe(against)}</span></button> <span>${
      numbers.sort((one, two) => one - two).map((number) => `#${number}`).join(" ")}</span></li>`).join("")}</ul>`;
}

function drawAll() {
  const box = $("#stats-fives"), one = shown.all;
  if (!one) { box.innerHTML = ""; return; }
  const rows = one.fives.map((row) => ({ ...row, team: "all", numbers: row.players, people: peopleOf(row.players.map((key) => one.players[key])) }));
  if (SHARED) return fill(box, "all", `${table("all", [{ id: one.name, title: one.name, rows }], {})}${note(rows)}<p class="hint">${T("조합을 누르면 계산 과정과 경기가 보입니다. 제목을 누르면 정렬됩니다.", "Select a group to see its games and how its numbers were worked out, or a heading to sort.")} ${T("선수 이름은 슛 위치에서 번호 옆에 입력할 수 있습니다.", "Player names can be typed beside the numbers under Shot profiles.")}</p>`);
  const note100 = T("공격권 100회당 득점입니다. 득점 ÷ 공격권 × 100으로 계산합니다.", "Points scored per 100 possessions: points ÷ possessions × 100.");
  const facts = one.styles.defences, label = DEFENCE();
  const verdict = !facts.enough ? T(`두 수비 모두 공격권이 ${ENOUGH_BALLS}회는 되어야 비교할 수 있습니다.`, `At least ${ENOUGH_BALLS} possessions against each defense are needed to compare.`)
    : facts.differ ? T("지역방어와 대인방어 상대 득점의 차이는 우연으로 보기 어렵습니다.", "The difference between zone and man-to-man is more than chance.")
      : T("지역방어와 대인방어 중 어느 쪽에 더 강한지 아직 알 수 없습니다. 차이가 우연일 수 있습니다.", "It is not yet known which defense the team scores better against. The difference may be chance.");
  const most = Math.max(1, ...facts.rows.map((row) => row.scored || 0));
  const summary = `<h2 class="met-title">${T("상대 수비별 팀 득점", "Team scoring by opponent defense")}</h2><div class="table-scroll"><table class="stat-table fives-table met-table"><tbody><tr class="team-head"><th class="name">${T("상대 수비", "Opponent defense")}</th>
    <th>${term(T("공격권", "Poss."), T("이 수비를 상대로 공격한 횟수입니다.", "Possessions with the ball against this defense."))}</th><th>${T("득점", "Points")}</th><th>${term(T("100회당 득점", "Scored per 100"), note100)}</th>
    <th>${term(T("오차", "Margin"), T("기록이 적을수록 커집니다. 실제 값은 열에 아홉은 이만큼 안에 있습니다.", "Larger when there are few possessions. Nine times out of ten the true value is this close."))}</th><th class="mix-cell"></th></tr>${facts.rows.map((row) => `<tr><td class="name">${label[row.defence]}</td><td>${row.possessions}</td><td>${row.points}</td><td>${row.scored ?? "-"}</td><td>${row.possessions ? `± ${row.margin}` : "-"}</td>
    <td class="mix-cell"><i class="work-bar"><i style="width:${(100 * (row.scored || 0)) / most}%"></i></i></td></tr>`).join("")}</tbody></table></div><p class="hint">${verdict}</p>`;
  const pick = `<div class="g-tools met-pick"><div class="g-sort"><label for="metDefence">${T("상대 수비", "Opponent defense")}</label><select id="metDefence">${[["", T("전체", "All")], ["zone", label.zone], ["man", label.man]].map(([kind, text]) => `<option value="${kind}"${kind === met ? " selected" : ""}>${text}</option>`).join("")}</select></div></div>`;
  if (met) return fill(box, "all", `${pick}${metTable(one, rows, note100)}`, summary);
  fill(box, "all", `${pick}${table("all", [{ id: one.name, title: one.name, rows }], {})}${note(rows)}<p class="hint">${T("조합을 누르면 계산 과정이 보입니다. 제목을 누르면 정렬되고, 앞의 숫자는 평점 순위입니다.", "Select a group to see how its numbers were worked out, or a heading to sort. The number in front is the rank by rating.")}</p>${nameless(one)}`, summary);
}
/* The same groups against one defence only. What they allow does not depend on it, so there is no rating. */
function metTable(one, rows, note100) {
  const some = inOrder(rows.filter((row) => row.versus[met][0]), sortMet), enough = some.filter((row) => row.versus[met][0] >= ENOUGH_BALLS);
  const few = some.filter((row) => row.versus[met][0] < ENOUGH_BALLS);     // one lucky shot is 300 per 100: no order by that
  const rank = new Map(inOrder(enough, { key: "metScored", down: true }).map((row, index) => [row, index + 1]));
  const listed = [...enough, ...(sortMet.key === "metScored" ? inOrder(few, { key: "metBalls", down: true }) : few)], fold = `met/${met}`, more = listed.length - 2 * MOST;
  const head = [["metBalls", T("공격권", "Poss."), T("이 5명이 이 수비를 상대로 공격한 횟수입니다.", "Possessions these five had the ball against this defense.")], ["metPoints", T("득점", "Points"), T("이 수비를 상대로 넣은 점수입니다.", "Points scored against this defense.")], ["metScored", T("100회당 득점", "Scored per 100"), note100]];
  const line = (row) => { const [balls, points] = row.versus[met];
    return `<tr><td class="name" translate="no"><span class="rank">${rank.get(row) || ""}</span><span class="five">${row.people}</span></td><td>${balls}</td><td>${points}</td><td title="${points} ÷ ${balls} × 100">${per100(points, balls)}</td></tr>`; };
  return `<div class="table-scroll"><table class="stat-table fives-table"><tbody><tr class="team-head"><th class="name" translate="no">${safe(one.name)}</th>${head.map(([key, label, help]) => `<th${ariaSort(key, sortMet)}>${term(label, help, key, sortMet)}</th>`).join("")}</tr>${
    (unfolded.has(fold) ? listed : listed.slice(0, 2 * MOST)).map(line).join("")}${listed.length ? "" : `<tr><td class="none" colspan="4">${T("이 수비를 상대로 한 공격이 아직 없습니다.", "No possessions against this defense yet.")}</td></tr>`}${
    more > 0 ? `<tr><td class="none" colspan="4"><button class="btn ghost small" type="button" data-fold="${fold}" aria-expanded="${unfolded.has(fold)}">${unfolded.has(fold) ? T("간단히 보기", "Show fewer") : T(`${more}개 더 보기`, `Show ${more} more`)}</button></td></tr>` : ""}</tbody></table></div>
    <p class="hint">${enough.length ? T(`공격권이 ${ENOUGH_BALLS}회 미만인 조합은 100회당 득점 순으로 매기지 않고 아래에 둡니다.`, `Groups with under ${ENOUGH_BALLS} possessions stay below and are not ordered by points per 100.`) : T(`아직 이 수비를 상대로 공격권이 ${ENOUGH_BALLS}회 이상인 조합이 없어, 순위나 100회당 득점 순 정렬이 없습니다.`, `No group has ${ENOUGH_BALLS} possessions against this defense yet, so there is no rank and no order by points per 100.`)} ${
      T("실점과 평점은 우리 수비에도 달려 있어 나누지 않습니다.", "Points allowed and rating also depend on your own defense, so they are not split.")}</p>`;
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
  const game = target.closest("[data-game]"), head = target.closest("[data-sort]");
  if (game) return openJob(game.dataset.game);
  if (head && met) { sortMet = nextSort(sortMet, head.dataset.sort); drawAll(); return $(`#stats-fives [data-sort="${sortMet.key}"]`).focus({ preventScroll: true }); }
  if (head) { sort = nextSort(sort, head.dataset.sort, ["allowed"]); drawAll(); return $(`#stats-fives [data-sort="${sort.key}"]`).focus({ preventScroll: true }); }
  return toggle(target.closest("[data-five]"), opened, "five", drawAll) || toggle(target.closest("[data-fold]"), unfolded, "fold", drawAll);
});
$("#stats-fives").addEventListener("change", ({ target }) => { if (target.id === "metDefence") { met = target.value; drawAll(); $("#metDefence").focus({ preventScroll: true }); } });
document.addEventListener("language", () => { drawBox("quarter"); drawBox("game"); });
