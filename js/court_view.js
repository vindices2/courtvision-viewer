/* The video, alone or with the court from above, with one play button and one time bar.
 * The court has no clock of its own: it is drawn for the frame the video shows.
 * Someone who was not seen at that time gets no dot: a place is never guessed. */
const $ = (selector) => document.querySelector(selector);
const T = (korean, english) => (window.courtLanguage() === "en" ? english : korean);
const page = window.courtWords, draw = window.courtDraw;
const video = $("#video"), wrap = $("#tabReview .video-wrap"), card = $("#tabReview .video-card"), bar = $("#tabReview .video-bar");
const MODES = { video: ["영상", "Video"], both: ["영상 + 2D 코트", "Video + 2D court"] };
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
const PIECE = 40;                    // drawing units in a metre, as in the playbook
const DOUBTFUL = 0.2;                // doubt.ASK
const SURE = 0.6;                    // from here on the court is trusted

const FOREIGN = video.localName !== "video";      // YouTube on the shared page: it keeps its own buttons

let mode = "video", length = 0, dots = new Map(), drag = false;
try { const kept = localStorage.getItem("cv-view"); if (MODES[kept] || kept === "court") mode = MODES[kept] ? kept : "both"; } catch (_) { /* private window */ }

wrap.insertAdjacentHTML("beforeend", '<div class="live-court"><svg id="liveCourt" role="img" preserveAspectRatio="xMidYMid meet"></svg><p id="liveNote" hidden></p></div>');
wrap.insertAdjacentHTML("afterend", `<div class="video-track"><span id="marksName"></span><div id="videoMarks" aria-hidden="true"></div>
  <span id="videoTime"></span><input type="range" id="videoSeek" min="0" max="1" step="0.1" value="0">
  <span id="sureName"></span><div id="courtSure" class="confidence-strip" aria-hidden="true"></div></div>`);
bar.insertAdjacentHTML("afterbegin", `<button class="btn primary" type="button" id="videoPlay"></button>
  <select id="videoSpeed" class="mini-select">${SPEEDS.map((speed) => `<option value="${speed}"${speed === 1 ? " selected" : ""}>${speed}×</option>`).join("")}</select>
  <button class="btn" type="button" id="videoSound"></button><button class="btn" type="button" id="videoFull"></button>`);
bar.insertAdjacentHTML("beforeend", `<div class="segmented" id="videoMode" role="group">${Object.keys(MODES).map((key) => `<button class="seg" type="button" data-mode="${key}"></button>`).join("")}</div>`);
card.classList.add("own-bar");
if (!FOREIGN) video.removeAttribute("controls");
$("#videoSound").classList.toggle("hidden", FOREIGN);
$("#videoFull").classList.toggle("hidden", FOREIGN && !card.requestFullscreen);

/* ---- time: the analysis counts from the start of the quarter, a video without boxes may start earlier ---- */
const offset = () => ($("#overlayToggle").checked ? 0 : Number(page.state.job?.trim_start_s) || 0);
const total = () => Number(page.state.result?.media?.duration_s) || Math.max(0, (video.duration || 0) - offset());
const at = () => Math.min(total(), Math.max(0, video.currentTime - offset()));
function go(time) { video.currentTime = Math.min(total(), Math.max(0, time)) + offset(); }
function toggle() {
  if (!video.paused) return video.pause();
  if (at() >= total() - 0.2) go(0);
  video.play().catch(() => {});
}

/* ---- the court ---- */
function layCourt(metres) {
  length = metres;
  const svg = $("#liveCourt");
  svg.setAttribute("viewBox", draw.courtBox(length));
  draw.courtShape(card, length);
  svg.innerHTML = `${draw.courtLines(length)}<g id="liveDots"></g><g id="liveBall" hidden><circle cx="21" cy="21" r="12"></circle></g>`;      // beside the dot of who has it: the number stays readable
  dots = new Map();
}

function dotOf(player) {
  let dot = dots.get(player.track_id);
  if (!dot) {
    dot = document.createElementNS("http://www.w3.org/2000/svg", "g");
    dot.innerHTML = '<circle r="26"></circle><text y="1"></text>';
    $("#liveDots").append(dot);
    dots.set(player.track_id, dot);
  }
  const number = String(player.jersey_number ?? ""), about = page.asked && Math.abs(page.asked.t - at()) < 4 ? page.asked.who : [];
  if (dot.lastChild.textContent !== number) dot.lastChild.textContent = number;
  dot.setAttribute("class", `live-dot ${player.team === "home" ? "home" : "away"}${about.length && !about.includes(player.track_id) ? " faded" : ""}`);
  return dot;
}

function put(node, place, toX) {
  node.toggleAttribute("hidden", !place);
  if (place) node.setAttribute("transform", `translate(${toX(place.x).toFixed(1)},${((15 - place.y) * PIECE + PIECE).toFixed(1)})`);
}

function drawAt(time) {
  if (mode === "video" || !page.state.jobId) return;
  const found = page.state.plays.find((each) => time >= each.start_t && time <= each.end_t + 0.05);
  const metres = found?.court_length || page.state.plays[0]?.court_length || draw.FULL_M;
  if (metres !== length) layCourt(metres);
  const play = found && draw.toTrueCourt(found), toX = draw.courtX(length), seen = new Set();
  for (const [player, points] of play ? draw.shownPoints(play) : []) {
    const place = draw.placeAt(points, time);
    if (!place) continue;
    seen.add(player.track_id);
    const dot = dotOf(player);
    dot.classList.toggle("guess", place.guess);
    put(dot, place, toX);
  }
  dots.forEach((dot, id) => { if (!seen.has(id)) dot.setAttribute("hidden", ""); });
  $("#liveNote").hidden = seen.size > 0;
  const ball = draw.placeAt(play?.ball, time);
  put($("#liveBall"), ball?.guess ? null : ball, toX);
}

/* ---- the bar ---- */
const moved = () => document.dispatchEvent(new Event("video-moved"));      // doubts.js: by hand, so its clip stops repeating
function showTime() {
  const time = at();
  if (!drag) $("#videoSeek").value = time;
  $("#videoTime").textContent = `${page.fmtMoment(time)} / ${page.fmtMoment(total())}`;
  $("#videoSeek").setAttribute("aria-valuetext", $("#videoTime").textContent);
}

function marks() {
  const end = total();
  $("#videoSeek").max = end || 1;
  $("#videoMarks").innerHTML = !end ? "" : page.state.events.map((event) => {
    const asks = event.type === "check" ? event.question !== "kept" : event.doubt >= DOUBTFUL && (event.source !== "manual" || event.checked === false);
    const scored = event.type === "shot_made" || event.type === "free_throw_made";
    if (!asks && !scored) return "";
    const says = [page.fmtMoment(event.t), asks ? T("확인 필요", "Needs review") : `${page.teamName(event.team)} ${page.eventLabel(event)}`].join(" ");
    return `<i class="${asks ? "ask" : event.team === "home" ? "home" : "away"}" data-t="${event.t}" title="${page.escapeHtml(says)}" style="left:${(event.t / end) * 100}%"></i>`;
  }).join("");
  courtSure();
  showTime();
}

/* How sure the court is. A game with several cameras has shots without a known court:
 * nobody has a place there. With one steady camera it is all green. */
function courtSure() {
  const { confidence_series: series = [] } = page.state.result?.homography || {}, box = $("#courtSure");
  const weak = series.filter((sure) => sure <= SURE).length / (series.length || 1);
  box.innerHTML = series.map((sure) => `<i style="background:var(--${sure > SURE ? "good" : sure > 0.3 ? "warn" : "bad"})"></i>`).join("");
  $("#marksName").textContent = T("득점", "Scoring");
  $("#sureName").textContent = series.length ? T(`코트 인식 ${Math.round((1 - weak) * 100)}%`, `Court ${Math.round((1 - weak) * 100)}%`) : T("코트 인식", "Court");
  box.title = T("빨간 구간은 코트를 알 수 없어 선수 위치와 플레이가 덜 정확합니다. 누르면 그 장면으로 갑니다", "The court could not be located in the red parts, so positions and plays are less accurate there. Click to go there");
}

function words() {
  $("#videoPlay").textContent = video.paused ? T("재생", "Play") : T("일시정지", "Pause");
  $("#videoSound").textContent = video.muted ? T("소리 켜기", "Sound on") : T("소리 끄기", "Mute");
  $("#videoFull").textContent = document.fullscreenElement === card ? T("화면 줄이기", "Exit full screen") : T("전체 화면", "Full screen");
  $("#videoSeek").setAttribute("aria-label", T("영상 시간", "Video time"));
  $("#videoSpeed").setAttribute("aria-label", T("재생 속도", "Speed"));
  $("#videoMode").setAttribute("aria-label", T("화면 선택", "View"));
  $("#liveCourt").setAttribute("aria-label", T("위에서 본 코트와 선수 위치", "Court from above with the players"));
  bar.querySelectorAll("[data-mode]").forEach((button) => {
    button.textContent = T(...MODES[button.dataset.mode]);
    button.classList.toggle("active", button.dataset.mode === mode);
    button.setAttribute("aria-pressed", button.dataset.mode === mode);
  });
  $("#liveNote").textContent = T("이 장면에서는 선수 위치를 알 수 없습니다", "Player positions are unknown in this part");
  $("#overlayToggle + span").textContent = T("등번호와 박스", "Boxes");
  card.dataset.view = mode;
}

function choose(next) {
  mode = next;
  try { localStorage.setItem("cv-view", mode); } catch (_) { /* private window */ }
  words();
  drawAt(at());
}

/* ---- every frame the video shows ---- */
const byFrame = "requestVideoFrameCallback" in video;
function frame(_, shown) {
  drawAt(shown.mediaTime - offset());
  video.requestVideoFrameCallback(frame);
}
function loop() {
  drawAt(at());
  if (!video.paused) requestAnimationFrame(loop);
}
if (byFrame) video.requestVideoFrameCallback(frame);
else video.addEventListener("play", loop);

video.addEventListener("timeupdate", () => {
  if (offset() && !video.paused && video.currentTime - offset() > total()) video.pause();      // the quarter is over, the file is not
  showTime();
});
video.addEventListener("seeked", () => { showTime(); drawAt(at()); });
video.addEventListener("loadedmetadata", () => { video.playbackRate = Number($("#videoSpeed").value); marks(); drawAt(at()); });
["play", "pause", "volumechange"].forEach((name) => video.addEventListener(name, words));
video.addEventListener("click", toggle);
document.addEventListener("fullscreenchange", words);
document.addEventListener("language", () => { words(); marks(); });
document.addEventListener("asked", () => drawAt(at()));
/* the colour of the jerseys; nobody's colour while another quarter's is on its way */
let painted = null;
async function wear() {
  const id = page.state.jobId;
  if (painted === id) return;
  painted = id;
  draw.paintTeams({});
  const colors = await page.api(`/api/jobs/${id}/colors`).catch(() => ({}));
  if (id === page.state.jobId) draw.paintTeams(colors);
}
document.addEventListener("job-opened", () => {
  painted = null;
  wear();                                              // a whole game's box score shows the colours too
});
document.addEventListener("events-shown", () => { wear(); marks(); drawAt(at()); });

$("#videoPlay").addEventListener("click", toggle);
$("#videoSound").addEventListener("click", () => { video.muted = !video.muted; });
$("#videoSpeed").addEventListener("change", (event) => { video.playbackRate = Number(event.target.value); });
$("#videoSeek").addEventListener("input", (event) => { drag = true; moved(); go(Number(event.target.value)); });
$("#videoMarks").addEventListener("click", ({ target }) => { if (target.dataset.t) { moved(); go(target.dataset.t - 3); video.play().catch(() => {}); } });
$("#courtSure").addEventListener("click", (event) => {
  const box = event.currentTarget.getBoundingClientRect();
  moved();
  go(((event.clientX - box.left) / box.width) * total());
});
$("#videoSeek").addEventListener("change", () => { drag = false; showTime(); });
$("#videoMode").addEventListener("click", (event) => { const next = event.target.closest("[data-mode]")?.dataset.mode; if (next) choose(next); });
$("#videoFull").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (card.requestFullscreen) card.requestFullscreen().catch(() => {});
  else video.webkitEnterFullscreen?.();                    // iPhone: only a video can fill the screen
});
document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]") || !card.offsetParent) return;
  if (event.target.closest("input, select, textarea, button, summary, a, [contenteditable]")) return;
  if (event.key === " ") toggle();
  else if (event.key === "ArrowLeft" || event.key === "ArrowRight") { moved(); go(at() + (event.key === "ArrowLeft" ? -5 : 5)); }
  else return;
  event.preventDefault();
});
words();
