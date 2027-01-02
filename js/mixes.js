/* Two tabs of "Team stats": where the players of a team shoot from, and how mixes of such players
 * do together. Worked out on the server (pipeline/styles.py). Not on the shared page. */
const shotBox = document.querySelector("#stats-shots"), mixBox = document.querySelector("#stats-mixes");
const { escapeHtml: safe, watchGame, closeGamePlayer } = window.courtWords;
const { T, signed, term, ariaSort, nextSort, work, dayOf, SHARED } = window.teamStats;
const ZONES = ["key", "mid", "three"], STYLES = ["inside", "mid_range", "outside", "mixed"], ENOUGH = 20;
const narrow = matchMedia("(max-width: 480px)");   // no bars there, so the box to tick goes above the table
let madeToo = localStorage.getItem("cv-shots-made") === "1";   // the shooting percentages beside the shares
let team = null, by = "inside", player = "", few = false, chosen = "", sort = { key: "shots", down: true };
const opened = new Set();

const WORD = () => ({ key: T("페인트존", "Key"), mid: T("미드레인지", "Mid-range"), three: T("3점", "Three"),
  inside: T("골밑", "inside"), mid_range: T("미드레인지", "mid-range"), outside: T("외곽", "outside"), mixed: T("혼합", "mixed"), other: T("그 외", "others") });
const nameOf = (key) => { const one = team.players[key]; return one?.name || `#${one?.worn.at(-1) ?? "?"}`; };
const all = (row) => ZONES.reduce((sum, zone) => sum + row[zone][0], 0);
const share = (row, zone) => (all(row) ? (100 * row[zone][0]) / all(row) : 0);
const percent = (part, whole) => `${whole ? Math.round((100 * part) / whole) : 0}%`;

/* ------------------------------------------------ shot profiles */
const COLUMNS = () => [
  ["shots", T("슛", "Shots"), T("자유투를 제외한 야투 시도 수입니다.", "Field goal attempts. Free throws are not included.")],
  ["key", T("페인트존", "Key"), T("전체 슛 중 페인트존에서 던진 비율입니다. 성공률이 아닙니다.", "The percentage of a player's shots taken in the key. This is not the shooting percentage.")],
  ["mid", T("미드", "Mid"), T("전체 슛 중 페인트존과 3점 라인 사이에서 던진 비율입니다. 성공률이 아닙니다.", "The percentage of a player's shots taken between the key and the three-point line. This is not the shooting percentage.")],
  ["three", T("3점", "Three"), T("전체 슛 중 3점슛의 비율입니다. 성공률이 아닙니다.", "The percentage of a player's shots that are three-pointers. This is not the shooting percentage.")],
  ["style", T("유형", "Style"), T("슛의 절반 이상을 던진 위치입니다. 그런 위치가 없으면 혼합으로 표시하며, 슛이 20개 이상인 선수만 표시합니다.", "The area where a player takes at least half of their shots, or mixed if there is none. Shown for players with 20 or more shots.")]];

function inOrder(rows) {
  const value = (row) => (sort.key === "shots" ? all(row) : sort.key === "style" ? -STYLES.indexOf(row.style) : share(row, sort.key));
  const side = sort.down ? -1 : 1, zone = sort.key.startsWith("made-") ? sort.key.slice(5) : "";
  const made = (row) => (row[zone][0] ? row[zone][1] / row[zone][0] : 0);
  return [...rows].sort((a, b) => (all(a) < ENOUGH) - (all(b) < ENOUGH)            // a few shots say little: always below
    || (zone ? !a[zone][0] - !b[zone][0] || side * (made(a) - made(b)) || b[zone][0] - a[zone][0] : 0)   // no shots from there: after the others
    || (zone ? 0 : sort.key === "name" ? side * nameOf(a.player).localeCompare(nameOf(b.player), "ko") : side * (value(a) - value(b))) || all(b) - all(a));
}

/* Half a court with the basket on top, 15 m wide. A spot is [metres from the baseline, across, zone, made, second of the video, quarter]. */
const DEEP = 11.4, ARC = "M0.9 0V2.99A6.75 6.75 0 0 0 14.1 2.99V0";
function court(row) {
  const word = WORD();
  const day = (date) => (date ? T(dayOf(date), new Date(`${date}T00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })) : dayOf(date));
  const said = ([, , zone, made, , quarter]) => { const game = team.played[quarter];
    return `${word[zone]}, ${made ? T("성공", "made") : T("실패", "missed")}${game ? `\n${day(game.date)} vs ${game.against}, ${game.quarter}Q` : ""}`; };
  const dots = row.spots.map((spot) => { const [deep, across, zone, made, at, quarter] = spot, watch = quarter && at != null, place = `cx="${across}" cy="${Math.min(deep, DEEP - 0.3)}"`;
    return `<g class="shot${watch ? ` watch${`${quarter} ${at}` === playing ? " playing" : ""}` : " unseen"}" data-tip="${safe(said(spot))}"${watch ? ` data-shot="${safe(quarter)}" data-at="${at}" role="button" tabindex="0" aria-label="${safe(said(spot))}"` : ""}>${watch ? `<circle class="reach" ${place} r=".36"/>` : ""}<circle class="${zone}${made ? "" : " miss"}" ${place} r=".19"/></g>`; }).join("");
  return `<svg class="shot-court" viewBox="-.1 -.1 15.2 ${DEEP + 0.1}" role="img" aria-label="${T("슛 차트", "Shot chart")}">
    <rect class="zone three" width="15" height="${DEEP}"/><path class="zone floor" d="${ARC}Z"/><path class="zone mid" d="${ARC}Z"/><path class="zone floor" d="M5.05 0H9.95V5.8H5.05Z"/><path class="zone key" d="M5.05 0H9.95V5.8H5.05Z"/>
    <path class="line" d="M0 ${DEEP}V0H15V${DEEP}M5.05 0V5.8H9.95V0M5.7 5.8A1.8 1.8 0 0 0 9.3 5.8M6.6 1.2H8.4M6.25 1.575A1.25 1.25 0 0 0 8.75 1.575${ARC}"/><circle class="line" cx="7.5" cy="1.575" r=".225"/>${dots}</svg>`;
}

/* The public page: quarters whose shots have wrong places, one line for a game. */
function leftOut() {
  const games = new Map();
  for (const { date, against, quarter } of team?.left_out || []) { const name = `${dayOf(date)} vs ${safe(against)}`; games.set(name, [...(games.get(name) || []), quarter]); }
  return [...games].map(([name, quarters]) => { const which = quarters.sort().map((quarter) => `${quarter}Q`).join(", ");
    return `<p class="hint">${T(`${name}, ${which}의 슛은 위치가 정확하지 않아 제외했습니다.`, `Shots from ${name}, ${which} are not included because their locations are inaccurate.`)}</p>`; }).join("");
}

function panel(row, title) {
  const word = WORD(), total = all(row), missing = total - row.spots.length;
  const most = ZONES.reduce((best, zone) => (row[zone][0] > row[best][0] ? zone : best));
  const why = row.style === undefined ? "" : !row.style ? T(`슛이 20개 이상이어야 유형을 표시합니다. 현재 ${total}개입니다.`, `A style is shown from 20 shots. This player has ${total}.`)
    : row.style === "mixed" ? T("절반 이상을 차지하는 위치가 없어 유형은 혼합입니다.", "No area accounts for half of the shots, so the style is mixed.")
      : T(`${word[most]} 비율이 절반 이상이라 유형은 ${word[row.style]}입니다.`, `At least half of the shots come from ${{ key: "the key", mid: "mid-range", three: "three-point range" }[most]}, so the style is ${word[row.style]}.`);
  return `<div class="shot-panel"><h3 translate="no">${title}</h3>${court(row)}
    <p class="shot-legend"><span><i class="dot"></i>${T("성공", "Made")}</span><span><i class="dot miss"></i>${T("실패", "Missed")}</span><span>${T("점을 누르면 영상을 볼 수 있습니다", "Select a dot to watch the shot")}</span>${row.spots.some((spot) => spot[4] == null) ? `<span>${T("흐린 점: 영상이 없는 슛", "Faint dots: no video available")}</span>` : ""}</p>
    <table class="shot-sums"><thead><tr><th></th><th>${T("비율", "Share of shots")}</th><th>${T("성공률", "Made")}</th></tr></thead><tbody>${ZONES.map((zone) => { const [taken, made] = row[zone];
      return `<tr><th><i class="swatch ${zone}"></i>${word[zone]}</th><td>${taken ? `${taken} ÷ ${total} = ${percent(taken, total)}` : "-"}</td><td>${taken ? `${made} ÷ ${taken} = ${percent(made, taken)}` : "-"}</td></tr>`; }).join("")}</tbody></table>
    ${why ? `<p class="hint">${why}</p>` : ""}${missing ? `<p class="hint">${T(`위치를 알 수 없는 슛 ${missing}개는 차트에 표시하지 않았습니다.`, `${missing} ${missing === 1 ? "shot" : "shots"} with an unknown location ${missing === 1 ? "is" : "are"} not shown.`)}</p>` : ""}${leftOut()}</div>`;
}

const headOf = (key) => window.localNames.html(team.players[key]);
document.addEventListener("names-changed", ({ detail }) => { const title = shotBox.querySelector(".shot-panel h3"); if (detail.typed && chosen && title) title.innerHTML = headOf(chosen); });
function drawShots() {
  const rows = [...(team?.styles.players || [])], has = new Set(rows.map((row) => row.player));
  if (SHARED && team?.games) for (const key of Object.keys(team.players)) if (!has.has(key) && (!team.here || team.here.has(key))) rows.push({ player: key, key: [0, 0], mid: [0, 0], three: [0, 0], spots: [] });   // can be named too
  if (!rows.length) { shotBox.innerHTML = team ? `<p class="hint">${team.games ? T("아직 기록된 슛이 없습니다.", "No shots yet.") : T("경기를 하나 이상 선택하세요.", "Select at least one game.")}</p>` : ""; return; }
  const word = WORD(), whole = { player: "", spots: rows.flatMap((row) => row.spots) };
  for (const zone of ZONES) whole[zone] = [0, 1].map((at) => rows.reduce((sum, row) => sum + row[zone][at], 0));
  const now = rows.find((row) => row.player === chosen) || whole;
  const title = (row) => (row === whole ? T("팀 전체", "Whole team") : headOf(row.player));
  const line = (row) => `<tr data-shooter="${safe(row.player)}"${row === now ? ' class="chosen"' : ""}><td class="name"><button class="five" type="button" aria-pressed="${row === now}"${row === whole ? "" : ' translate="no"'}>${row !== whole && SHARED ? window.localNames.numbers(team.players[row.player]) : title(row)}</button>${row !== whole && SHARED ? window.localNames.field(row.player, team.players[row.player]) : ""}</td><td>${all(row)}</td>${
    ZONES.map((zone) => { const [taken, made] = row[zone]; return `<td${madeToo ? ' class="split"' : ""}>${taken ? `${Math.round(share(row, zone))}%` : "-"}</td>${madeToo ? `<td class="made"${taken ? ` title="${made} ÷ ${taken}"` : ""}>${taken ? percent(made, taken) : "-"}</td>` : ""}`; }).join("")}<td class="mix-cell"><span class="shot-mix" aria-hidden="true">${ZONES.map((zone) => (row[zone][0] ? `<i class="${zone}" style="flex:${row[zone][0]}"></i>` : "")).join("")}</span></td>${SHARED ? "" : `<td>${row === whole ? "" : row.style ? word[row.style] : "-"}</td>`}</tr>`;
  const toggle = `<label class="toggle"><input type="checkbox" id="shotsMade"${madeToo ? " checked" : ""} /><span>${T("성공률 표시", "Show shooting %")}</span></label>`;
  const bars = `<th class="mix-cell">${narrow.matches ? "" : toggle}</th>`;       // the box to tick stands over the right end of the bars
  const head = COLUMNS().filter(([key]) => !SHARED || key !== "style").map(([key, label, tip]) => `${key === "style" ? bars : ""}<th${madeToo && ZONES.includes(key) ? ' class="split"' : ""}${ariaSort(key, sort)}>${ZONES.includes(key) && !madeToo ? `<i class="swatch ${key}"></i>` : ""}${term(madeToo && ZONES.includes(key) ? T("비율", "Share") : label, tip, key, sort)}</th>${madeToo && ZONES.includes(key) ? `<th class="made"${ariaSort(`made-${key}`, sort)}>${term(T("성공률", "Made"), T("이 위치에서 던진 슛의 성공률입니다. 시도가 적으면 참고만 하세요.", "The percentage of shots from this area that were made. Read it with care when there are few attempts."), `made-${key}`, sort)}</th>` : ""}`).join("");
  shotBox.innerHTML = `<p class="hint shot-about">${T("선수별로 어느 위치에서 슛을 많이 던지는지 보여 줍니다.", "See where each player takes their shots: in the key, from mid-range or from three.")}</p>
    ${narrow.matches ? toggle : ""}
    <div class="shot-cols${madeToo ? " with-made" : ""}"><div><div class="table-scroll"><table class="stat-table fives-table"><tbody><tr class="over-head"><td></td><td></td>${madeToo ? ZONES.map((zone) => `<td class="split" colspan="2"><span><i class="swatch ${zone}"></i>${word[zone]}</span></td>`).join("") : `<td colspan="3"><span>${T("전체 슛 중 비율", "Share of shots")}</span></td>`}${narrow.matches ? "" : `<td class="mix-cell"></td>${SHARED ? "" : "<td></td>"}`}</tr><tr class="team-head"><th class="name"${ariaSort("name", sort)}>${term(T("선수", "Player"), T("누르면 이름순으로 정렬합니다.", "Sorts by name."), "name", sort)}</th>${head}${SHARED ? bars : ""}</tr>${
    line(whole)}${inOrder(rows).map(line).join("")}</tbody></table></div>
    <p class="hint">${T("선수를 누르면 슛 차트를 볼 수 있습니다. 항목 이름을 누르면 정렬되고, 마우스를 올리면 설명이 나옵니다. 슛이 20개 미만인 선수는 아래에 표시합니다.", "Select a player to see their shot chart, or a column heading to sort. Hover over a column heading for a description. Players with fewer than 20 shots are listed last.")}</p>${window.localNames.footnote(rows.map((row) => team.players[row.player]))}${SHARED ? window.localNames.tools() : ""}</div>${panel(now, title(now))}</div>`;
}

/* The small player of the box score: the shots stay open beside it. */
let playing = "";                                // the shot in the player: quarter and second
const markPlaying = () => shotBox.querySelectorAll("[data-shot]").forEach((shot) => shot.classList.toggle("playing", `${shot.dataset.shot} ${shot.dataset.at}` === playing));
function watchShot(shot) {
  playing = `${shot.dataset.shot} ${shot.dataset.at}`;
  watchGame(shot.dataset.shot, Number(shot.dataset.at), shot.dataset.tip.replace("\n", ". "));
  markPlaying();
}
document.addEventListener("player-closed", () => { playing = ""; markPlaying(); });
shotBox.addEventListener("change", ({ target }) => {
  if (target.id !== "shotsMade") return;
  madeToo = target.checked; localStorage.setItem("cv-shots-made", madeToo ? "1" : "0");
  if (!madeToo && sort.key.startsWith("made-")) sort = { key: "shots", down: true };
  drawShots();
  shotBox.querySelector("#shotsMade").focus({ preventScroll: true });
});
narrow.addEventListener("change", () => { if (team) drawShots(); });
shotBox.addEventListener("keydown", (event) => {
  const shot = event.target.closest("[data-shot]");
  if (shot && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); watchShot(shot); }
});
shotBox.addEventListener("click", ({ target }) => {
  const shot = target.closest("[data-shot]");
  if (shot) return watchShot(shot);
  if (target.closest(".name-field")) return;      // typing a name does not choose the row
  const head = target.closest("[data-sort]"), row = target.closest("[data-shooter]");
  if (head) { sort = nextSort(sort, head.dataset.sort, ["name"]); drawShots(); shotBox.querySelector(`[data-sort="${sort.key}"]`).focus({ preventScroll: true }); }
  if (row) {
    chosen = row.dataset.shooter; drawShots();
    shotBox.querySelector(".chosen button").focus({ preventScroll: true });
    if (matchMedia("(max-width: 900px)").matches) shotBox.querySelector(".shot-panel").scrollIntoView({ block: "start", behavior: "smooth" });
  }
});

/* ------------------------------------------------ style mixes */
const mixOf = (mix) => Object.entries(mix).map(([kind, count]) => T(`${WORD()[kind]} ${count}`, `${count} ${WORD()[kind]}`)).join(", ");

function mixTable({ rows, left_out: leftOut, differ }) {
  const enough = rows.filter((row) => row.enough), short = rows.filter((row) => !row.enough);
  const wide = Math.max(20, ...enough.map((row) => Math.abs(row.net) + row.margin)), at = (value) => 50 + (50 * Math.max(-wide, Math.min(wide, value))) / wide;
  const line = (row) => {
    const key = Object.entries(row.mix).join(), open = opened.has(key), from = at(row.net - row.margin), to = at(row.net + row.margin);
    return `<tr><td class="name"><button class="five" type="button" data-mix="${key}" aria-expanded="${open}">${mixOf(row.mix)}</button></td><td>${row.possessions + row.defended}</td><td>${signed(row.net)}</td><td>± ${row.margin}</td>
      <td class="range-cell"><span class="range" aria-hidden="true"><i class="span" style="left:${from}%;width:${to - from}%"></i><i class="spot" style="left:${at(row.net)}%"></i></span></td></tr>${open ? `<tr class="who-row"><td colspan="5">${work(row)}</td></tr>` : ""}`;
  };
  const verdict = enough.length < 2 ? T("아직 비교할 만큼 기록이 쌓이지 않았습니다.", "There are not enough possessions to compare mixes yet.")
    : differ ? T("일부 조합은 기록 차이가 뚜렷합니다.", "At least two mixes differ by more than chance alone would explain.")
      : T("아직 기록이 적어 어느 조합이 더 나은지 판단하기 어렵습니다.", "There is not enough data yet to say which mix is better.");
  const head = [[T("공격권", "Poss."), T("이 조합이 뛴 공격권 수입니다(공격 + 수비).", "Possessions played by this mix, on offense and defense.")],
    [T("득실차", "Net"), T("100회당 득점에서 100회당 실점을 뺀 값입니다.", "Points scored minus points allowed per 100 possessions.")],
    [T("오차", "Margin"), T("실제 값이 이 범위 안에 있을 가능성이 약 90%입니다. 기록이 쌓일수록 줄어듭니다.", "The true value is within this range about 90% of the time. It shrinks as possessions add up.")]];
  return `<p class="hint">${verdict}</p>${rows.length ? `<div class="table-scroll"><table class="stat-table fives-table"><tbody><tr class="team-head"><th class="name">${T("코트 위 5명의 유형", "Styles on court")}</th>${
    head.map(([label, tip]) => `<th>${term(label, tip)}</th>`).join("")}<th class="range-cell">${term(T("오차 범위", "Range"), T("점은 득실차, 선은 오차 범위, 세로선은 0입니다. 선이 겹치면 어느 쪽이 나은지 판단하기 어렵습니다.", "The dot is the net, the line is the margin and the vertical mark is 0. If two lines overlap, neither mix is clearly better."))}</th></tr>${enough.map(line).join("")}${
    short.length ? `<tr><td class="none" colspan="5"><button class="btn ghost small" type="button" data-few aria-expanded="${few}">${few ? T("공격권 20회 미만 숨기기", "Hide mixes under 20 possessions") : T(`공격권 20회 미만 ${short.length}개 보기`, `Show ${short.length} under 20 possessions`)}</button></td></tr>` : ""}${
    few ? short.map(line).join("") : ""}</tbody></table></div><p class="hint">${T("조합을 누르면 계산 과정을 볼 수 있습니다.", "Select a mix to see how its stats were calculated.")}</p>` : ""}${
    leftOut ? `<p class="hint">${T(`유형이 없는 선수가 뛴 공격권 ${leftOut}회는 제외했습니다.`, `${leftOut} possessions are not included because a player on the court has no style yet.`)}</p>` : ""}
    <p class="hint">${T("상대 팀의 전력은 반영하지 않았습니다.", "Opponent strength is not taken into account.")}</p>`;
}

function drawMixes() {
  const kinds = team?.styles.mixes[by];
  if (!kinds) { mixBox.innerHTML = ""; return; }
  if (!kinds[player]) player = "";
  const held = document.activeElement?.closest?.("#stats-mixes") ? document.activeElement.id : "";
  const option = (value, label, now) => `<option value="${safe(value)}"${value === now ? " selected" : ""}>${safe(label)}</option>`;
  mixBox.innerHTML = `<div class="g-tools"><div class="g-sort"><label for="stylesBy">${T("구분", "Compare")}</label><select id="stylesBy">${option("inside", T("골밑 선수 수", "Number of inside players"), by)}${option("full", T("모든 유형", "All styles"), by)}</select></div>
      <div class="g-sort"><label for="stylesWith">${T("함께 뛴 선수", "With")}</label><select id="stylesWith" translate="no">${Object.keys(kinds).map((key) => option(key, key ? window.localNames.text(team.players[key]) : T("전체", "Anyone"), player)).join("")}</select></div></div>${mixTable(kinds[player])}`;
  if (held) document.getElementById(held)?.focus({ preventScroll: true });
}

mixBox.addEventListener("click", ({ target }) => {
  const mix = target.closest("[data-mix]");
  if (mix) { const key = mix.dataset.mix; if (!opened.delete(key)) opened.add(key); drawMixes(); [...mixBox.querySelectorAll("[data-mix]")].find((each) => each.dataset.mix === key)?.focus({ preventScroll: true }); }
  if (target.closest("[data-few]")) { few = !few; drawMixes(); mixBox.querySelector("[data-few]")?.focus({ preventScroll: true }); }
});
mixBox.addEventListener("change", ({ target }) => {
  if (target.id === "stylesBy") by = target.value;
  if (target.id === "stylesWith") player = target.value;
  drawMixes();
});
document.addEventListener("team-stats", ({ detail }) => { if (team && detail?.name !== team.name) closeGamePlayer(); team = detail; drawShots(); drawMixes(); });
