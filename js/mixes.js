/* Two tabs of "Team stats": where the players of a team shoot from, and how mixes of such players
 * do together. Worked out on the server (pipeline/styles.py). Not on the shared page. */
const shotBox = document.querySelector("#stats-shots"), mixBox = document.querySelector("#stats-mixes");
const { escapeHtml: safe, watchGame, closeGamePlayer } = window.courtWords;
const { T, signed, term, ariaSort, nextSort, work, dayOf, SHARED } = window.teamStats;
const ZONES = ["key", "mid", "three"], STYLES = ["inside", "mid_range", "outside", "mixed"], ENOUGH = 20;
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
  ["shots", T("슛", "Shots"), T("자유투를 뺀 모든 슛의 수입니다.", "All shots except free throws.")],
  ["key", T("페인트존", "Key"), T("전체 슛 중 페인트존 안에서 던진 비율입니다.", "Share of the player's shots taken inside the key.")],
  ["mid", T("미드", "Mid"), T("페인트존 밖, 3점 라인 안에서 던진 비율입니다.", "Share taken outside the key and inside the three-point line.")],
  ["three", T("3점", "Three"), T("3점 라인 밖에서 던진 비율입니다.", "Share taken from behind the three-point line.")],
  ["style", T("유형", "Style"), T("슛의 절반 이상이 나온 곳입니다. 절반을 넘는 곳이 없으면 혼합이고, 슛이 20개 미만이면 정하지 않습니다.", "Where at least half of the shots come from, otherwise mixed. Under 20 shots no style is given.")]];

function inOrder(rows) {
  const value = (row) => (sort.key === "shots" ? all(row) : sort.key === "style" ? -STYLES.indexOf(row.style) : share(row, sort.key));
  const side = sort.down ? -1 : 1;
  return [...rows].sort((a, b) => (all(a) < ENOUGH) - (all(b) < ENOUGH)            // a few shots say little: always below
    || (sort.key === "name" ? side * nameOf(a.player).localeCompare(nameOf(b.player), "ko") : side * (value(a) - value(b))) || all(b) - all(a));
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
  return `<svg class="shot-court" viewBox="-.1 -.1 15.2 ${DEEP + 0.1}" role="img" aria-label="${T("슛 위치", "Where the shots were taken")}">
    <rect class="zone three" width="15" height="${DEEP}"/><path class="zone floor" d="${ARC}Z"/><path class="zone mid" d="${ARC}Z"/><path class="zone floor" d="M5.05 0H9.95V5.8H5.05Z"/><path class="zone key" d="M5.05 0H9.95V5.8H5.05Z"/>
    <path class="line" d="M0 ${DEEP}V0H15V${DEEP}M5.05 0V5.8H9.95V0M5.7 5.8A1.8 1.8 0 0 0 9.3 5.8M6.6 1.2H8.4M6.25 1.575A1.25 1.25 0 0 0 8.75 1.575${ARC}"/><circle class="line" cx="7.5" cy="1.575" r=".225"/>${dots}</svg>`;
}

/* The public page: quarters whose shots have wrong places, one line for a game. */
function leftOut() {
  const games = new Map();
  for (const { date, against, quarter } of team?.left_out || []) { const name = `${dayOf(date)} vs ${safe(against)}`; games.set(name, [...(games.get(name) || []), quarter]); }
  return [...games].map(([name, quarters]) => { const which = quarters.sort().map((quarter) => `${quarter}Q`).join(", ");
    return `<p class="hint">${T(`${name}, ${which}의 슛은 위치가 정확하지 않아 뺐습니다.`, `Shots from ${name}, ${which} are left out because their places are not right.`)}</p>`; }).join("");
}

function panel(row, title) {
  const word = WORD(), total = all(row), missing = total - row.spots.length;
  const most = ZONES.reduce((best, zone) => (row[zone][0] > row[best][0] ? zone : best));
  const why = row.style === undefined ? "" : !row.style ? T(`슛이 ${total}개라 아직 유형을 정하지 않습니다. 20개부터 정합니다.`, `Only ${total} ${total === 1 ? "shot" : "shots"}, so no style yet. 20 are needed.`)
    : row.style === "mixed" ? T("절반이 넘는 곳이 없어 혼합입니다.", "No place has the larger half of the shots, so the style is mixed.")
      : T(`${word[most]} 비율이 절반 이상이라 유형은 ${word[row.style]}입니다.`, `At least half are from ${{ key: "the key", mid: "mid-range", three: "three" }[most]}, so the style is ${word[row.style]}.`);
  return `<div class="shot-panel"><h3 translate="no">${title}</h3>${court(row)}
    <p class="shot-legend"><span><i class="dot"></i>${T("성공", "Made")}</span><span><i class="dot miss"></i>${T("실패", "Missed")}</span><span>${T("점을 누르면 영상이 열립니다", "Select a dot to watch the shot")}</span>${row.spots.some((spot) => spot[4] == null) ? `<span>${T("흐린 점: 이 페이지에 영상이 없는 경기", "Faint dots: games without a video on this page")}</span>` : ""}</p>
    <table class="shot-sums"><thead><tr><th></th><th>${T("비율", "Share of shots")}</th><th>${T("성공률", "Made")}</th></tr></thead><tbody>${ZONES.map((zone) => { const [taken, made] = row[zone];
      return `<tr><th><i class="swatch ${zone}"></i>${word[zone]}</th><td>${taken ? `${taken} ÷ ${total} = ${percent(taken, total)}` : "-"}</td><td>${taken ? `${made} ÷ ${taken} = ${percent(made, taken)}` : "-"}</td></tr>`; }).join("")}</tbody></table>
    ${why ? `<p class="hint">${why}</p>` : ""}${missing ? `<p class="hint">${T(`위치를 모르는 슛 ${missing}개는 그림에 없습니다.`, `${missing} ${missing === 1 ? "shot has" : "shots have"} no known place and ${missing === 1 ? "is" : "are"} not drawn.`)}</p>` : ""}${leftOut()}</div>`;
}

const headOf = (key) => { const one = team.players[key]; const name = SHARED ? one.called : one.name; return `${window.localNames.numbers(one)}${name ? ` ${safe(name)}` : ""}`; };
document.addEventListener("names-changed", ({ detail }) => { const title = shotBox.querySelector(".shot-panel h3"); if (detail.typed && chosen && title) title.innerHTML = headOf(chosen); });
function drawShots() {
  const rows = [...(team?.styles.players || [])], has = new Set(rows.map((row) => row.player));
  if (SHARED && team) for (const key of Object.keys(team.players)) if (!has.has(key)) rows.push({ player: key, key: [0, 0], mid: [0, 0], three: [0, 0], spots: [] });   // can be named too
  if (!rows.length) { shotBox.innerHTML = team ? `<p class="hint">${T("아직 기록된 슛이 없습니다.", "No shots yet.")}</p>` : ""; return; }
  const word = WORD(), whole = { player: "", spots: rows.flatMap((row) => row.spots) };
  for (const zone of ZONES) whole[zone] = [0, 1].map((at) => rows.reduce((sum, row) => sum + row[zone][at], 0));
  const now = rows.find((row) => row.player === chosen) || whole;
  const title = (row) => (row === whole ? T("팀 전체", "Whole team") : headOf(row.player));
  const line = (row) => `<tr data-shooter="${safe(row.player)}"${row === now ? ' class="chosen"' : ""}><td class="name"><button class="five" type="button" aria-pressed="${row === now}"${row === whole ? "" : ' translate="no"'}>${row !== whole && SHARED ? window.localNames.numbers(team.players[row.player]) : title(row)}</button>${row !== whole && SHARED ? window.localNames.field(row.player, team.players[row.player]) : ""}</td><td>${all(row)}</td>${
    ZONES.map((zone) => `<td>${row[zone][0] ? `${Math.round(share(row, zone))}%` : "-"}</td>`).join("")}<td class="mix-cell"><span class="shot-mix" aria-hidden="true">${ZONES.map((zone) => (row[zone][0] ? `<i class="${zone}" style="flex:${row[zone][0]}"></i>` : "")).join("")}</span></td>${SHARED ? "" : `<td>${row === whole ? "" : row.style ? word[row.style] : "-"}</td>`}</tr>`;
  const head = COLUMNS().filter(([key]) => !SHARED || key !== "style").map(([key, label, tip]) => `${key === "style" ? `<th class="mix-cell"></th>` : ""}<th${ariaSort(key, sort)}>${ZONES.includes(key) ? `<i class="swatch ${key}"></i>` : ""}${term(label, tip, key, sort)}</th>`).join("");
  shotBox.innerHTML = `<div class="shot-cols"><div><div class="table-scroll"><table class="stat-table fives-table"><tbody><tr class="team-head"><th class="name"${ariaSort("name", sort)}>${term(T("선수", "Player"), T("누르면 이름순으로 정렬합니다.", "Sorts by name."), "name", sort)}</th>${head}${SHARED ? `<th class="mix-cell"></th>` : ""}</tr>${
    line(whole)}${inOrder(rows).map(line).join("")}</tbody></table></div>
    <p class="hint">${T("선수를 누르면 슛 위치가 보입니다. 제목을 누르면 정렬됩니다. 슛이 20개 미만인 선수는 항상 아래에 둡니다.", "Select a player to see the shots, or a heading to sort. Players with under 20 shots always stay below.")}</p>${SHARED ? window.localNames.tools() : ""}</div>${panel(now, title(now))}</div>`;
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
  const verdict = enough.length < 2 ? T("비교할 만큼 기록이 쌓인 조합이 아직 없습니다.", "There are not enough possessions yet to compare mixes.")
    : differ ? T("적어도 두 조합의 차이는 우연으로 보기 어렵습니다.", "At least two of these mixes differ by more than chance.")
      : T("아직 어느 조합이 더 낫다고 할 수 없습니다. 차이가 우연일 수 있습니다.", "No mix is clearly better yet. The differences may be chance.");
  const head = [[T("공격권", "Poss."), T("이 유형 조합이 뛴 공격권 수로, 공격과 수비를 합친 값입니다.", "Possessions played by this mix, attacking and defending.")],
    [T("득실차", "Net"), T("공격권 100회당 득점에서 100회당 실점을 뺀 값입니다.", "Points scored minus points allowed, each per 100 possessions.")],
    [T("오차", "Margin"), T("기록이 적을수록 커집니다. 실제 값은 열에 아홉은 득실차에서 이만큼 안에 있습니다.", "Larger when there are few possessions. Nine times out of ten the true value is this close to the net.")]];
  return `<p class="hint">${verdict}</p>${rows.length ? `<div class="table-scroll"><table class="stat-table fives-table"><tbody><tr class="team-head"><th class="name">${T("코트 위 5명의 유형", "Styles on court")}</th>${
    head.map(([label, tip]) => `<th>${term(label, tip)}</th>`).join("")}<th class="range-cell">${term(T("오차 범위", "Range"), T("점은 득실차, 선은 오차 범위, 세로줄은 0입니다. 선이 서로 겹치면 어느 쪽이 나은지 아직 알 수 없습니다.", "The dot is the net, the line its margin, the upright mark is 0. Where lines overlap, it is not yet known which is better."))}</th></tr>${enough.map(line).join("")}${
    short.length ? `<tr><td class="none" colspan="5"><button class="btn ghost small" type="button" data-few aria-expanded="${few}">${few ? T("공격권 20회 미만 숨기기", "Hide mixes under 20 possessions") : T(`공격권 20회 미만 ${short.length}개 보기`, `Show ${short.length} under 20 possessions`)}</button></td></tr>` : ""}${
    few ? short.map(line).join("") : ""}</tbody></table></div><p class="hint">${T("조합을 누르면 계산 과정이 보입니다.", "Select a mix to see how its numbers were worked out.")}</p>` : ""}${
    leftOut ? `<p class="hint">${T(`유형을 모르는 선수가 있어 공격권 ${leftOut}회는 뺐습니다.`, `${leftOut} possessions are left out: a player's style is not known.`)}</p>` : ""}
    <p class="hint">${T("상대 팀의 실력은 반영하지 않았습니다.", "The strength of the opponent is not taken into account.")}</p>`;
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
