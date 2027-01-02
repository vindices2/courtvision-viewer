/* A clip of the page "Playbook", right under its button: the video and, beside it, the coach's board of the
 * same moment. The board has no clock of its own: it is drawn for the frame the video shows. */
const { api, toast } = window.courtWords, board = window.courtDraw;
const T = (korean, english) => (window.courtLanguage() === "en" ? english : korean);
const SHARED = document.body.classList.contains("shared"), PLAYER = SHARED ? "youtube-video" : "video";
const quarters = new Map(), KEPT = 3, METRE = 40;          // quarters in memory: about 10 MB each
const TAIL = 2;       // a play ends with the shot: the ball still has to drop
let open = null;      // { box, video, svg, button, job, at, end, before, plays, play, on }

const sameClip = (button) => button.dataset.watch === open.job && button.dataset.at === open.at && button.dataset.title === open.title;

async function load(job) {
  if (!quarters.has(job)) {
    quarters.set(job, Promise.all([api(`/api/jobs/${job}/result`), api(`/api/jobs/${job}/colors`).catch(() => ({}))]).then(([{ plays = [], events = [] }, colors]) => {
      plays.forEach((play) => { play.events = events; });
      return { plays, colors };
    }));
    quarters.get(job).catch(() => quarters.delete(job));
    while (quarters.size > KEPT) quarters.delete(quarters.keys().next().value);
  }
  return quarters.get(job);
}

function words() {
  const { box } = open;
  box.querySelector("[data-close]").textContent = T("닫기", "Close");
  open.on.prev.textContent = T("‹ 이전 단계", "‹ Previous step");
  open.on.next.textContent = T("다음 단계 ›", "Next step ›");
  box.querySelector(".play-keys").replaceChildren(...[...document.querySelectorAll("#boardBar .board-key")].map((key) => key.cloneNode(true)));
}

function drawFrame() {
  if (!open?.plays) return;
  const { video, svg, on } = open, at = video.readyState ? video.currentTime : Number(open.at);
  const shown = open.end && at >= open.end - 0.05 && at <= open.end + TAIL + 0.5 ? open.end - 0.05 : at;      // not the next play yet
  const play = open.plays.find((one) => shown >= one.start_t && shown < one.end_t) || open.play
    || open.plays.find((one) => one.start_t <= Number(open.at) + 0.5 && one.end_t > Number(open.at)) || null;
  open.box.querySelector(".play-none").hidden = !!play;
  svg.classList.toggle("hidden", !play);
  if (!play) return;
  const length = play.court_length || board.FULL_M;
  if (open.play !== play) {
    open.play = play;
    svg.setAttribute("viewBox", board.courtBox(length));
    board.courtShape(open.box, length);
    svg.innerHTML = `${board.courtLines(length)}<g></g>`;
  }
  svg.lastElementChild.innerHTML = board.drawBoard(play, Math.min(Math.max(at, play.start_t), play.end_t), board.courtX(length), (metres) => (15 - metres) * METRE + METRE, on);
}
// Pauses once when the play is over. Playing on from there, or jumping past it, is the user's choice.
function stopAtEnd() {
  if (!open?.end) return;
  const { video, before } = open, at = video.currentTime, stop = open.end + TAIL;
  open.before = at;
  if (!video.paused && before < stop && at >= stop && at - before < 2) video.pause();
}
function follow() {
  if (!open) return;
  stopAtEnd();
  drawFrame();
  if (!open.video.paused) requestAnimationFrame(follow);
}

function step(by) {
  if (!open?.play?.board?.length) return;
  const { play, video } = open, index = Math.min(Math.max(board.stepAt(play, video.currentTime) + by, 0), play.board.length - 1);
  video.pause();
  video.currentTime = play.board[index].a + 0.01;
  drawFrame();                                             // YouTube takes a while to get there
}

async function watchPlay(button) {
  if (open && sameClip(button)) return closePlay();      // a second press closes it
  closePlay();
  const box = document.createElement("li"), { watch: job, at, end, title } = button.dataset;
  box.className = "play-view";
  box.innerHTML = `<div class="play-pair"><${PLAYER} controls playsinline preload="auto"></${PLAYER}><div class="play-court"><svg class="hidden" preserveAspectRatio="xMidYMid meet" role="img"></svg><p class="hint play-none"></p></div></div>
    <div class="play-steps"><button class="btn ghost small" type="button"></button><span class="chip">-</span><button class="btn ghost small" type="button"></button><span class="play-keys"></span><button class="btn ghost small" type="button" data-close></button></div>`;
  const video = box.querySelector(PLAYER), svg = box.querySelector("svg"), [prev, next] = box.querySelectorAll(".play-steps .btn");
  const mine = open = { box, video, svg, job, at, end: Number(end) || null, before: Number(at), title, plays: null, play: null, on: { id: "pv", step: box.querySelector(".chip"), prev, next, svg, playing: () => !video.paused } };
  svg.setAttribute("aria-label", T("작전판", "Coach's board"));
  box.querySelector(".play-none").textContent = T("작전판을 불러오는 중…", "Loading the coach's board…");
  prev.disabled = next.disabled = true;
  words();
  prev.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  box.querySelector("[data-close]").addEventListener("click", closePlay);
  video.addEventListener("loadedmetadata", () => { video.currentTime = Number(at); video.play()?.catch?.(() => {}); }, { once: true });
  video.addEventListener("play", follow);
  video.addEventListener("timeupdate", stopAtEnd);          // also while the tab is in the background
  for (const kind of ["seeked", "pause"]) video.addEventListener(kind, drawFrame);
  video.src = `/api/jobs/${job}/video/annotated`;
  button.closest("li").after(box);
  button.setAttribute("aria-expanded", "true");
  box.scrollIntoView({ block: "nearest" });
  if ("noboard" in button.dataset) {
    box.querySelector(".play-none").textContent = T("선수 위치가 정확하지 않아 작전판을 표시하지 않습니다.", "No coach's board: player locations are not accurate in this quarter.");
    return;
  }
  try {
    const { plays, colors } = await load(job);
    if (open !== mine) return;
    board.paintTeams(colors);
    open.plays = plays;
    box.querySelector(".play-none").textContent = T("이 장면에는 작전판이 없습니다.", "No coach's board for this clip.");
    drawFrame();
  } catch (error) { if (open === mine) { box.querySelector(".play-none").textContent = T("작전판을 불러오지 못했습니다.", "The coach's board could not be loaded."); toast(error.message, "error"); } }
}

function closePlay() {
  if (!open) return;
  const { box, video } = open, button = [...document.querySelectorAll("#bookPage [data-watch]")].find(sameClip);
  open = null;
  video.pause();
  if (!SHARED) { video.removeAttribute("src"); video.load(); }                   // lets go of the file
  box.remove();
  button?.setAttribute("aria-expanded", "false");
}

// The page is drawn anew when the games change: the clip goes back under its button, or closes with it.
function keepPlay() {
  const played = open && !open.video.paused;
  return () => {
    if (!open) return;
    const button = [...document.querySelectorAll("#bookPage [data-watch]")].find((one) => one.dataset.watch === open.job && one.dataset.at === open.at);
    if (!button || SHARED) return closePlay();             // YouTube does not survive being moved
    open.title = button.dataset.title;                     // in the language of now
    button.closest("li").after(open.box);
    button.setAttribute("aria-expanded", "true");
    words();
    if (played) open.video.play()?.catch?.(() => {});
  };
}
document.addEventListener("theme", () => drawFrame());
window.courtPlay = { watchPlay, closePlay, keepPlay };
