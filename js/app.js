/* Court Vision front-end (vanilla ES module, no build step)
 *
 * Sections
 *   1. helpers + API
 *   2. boot: health, roster, jobs
 *   3. ingestion: chunked file upload, YouTube/YouTube Live URL
 *   4. job progress (WebSocket with polling fallback), GPU 0 / GPU 1
 *   5. review tab: video, box score, track mapper, event log, calibration
 *   6. playbook tab: FIBA court SVG, play animation, library
 */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  roster: null,
  health: null,
  jobId: null,
  job: null,
  result: null,
  box: null,
  tracks: [],
  plays: [],
  events: [],
  playbook: null,
  court: null,
  selectedPlay: null,
  playing: false,
  t: 0,
  speed: 1,
  raf: null,
  lastFrame: 0,
  calib: { time: 0, points: [], pick: null, preview: null, anchors: [] },
  sortKey: "team",
  sortDir: 1,
  eventFilter: "",
  teamFilter: "",
};

/* A team is shown in the colour of its jersey (court_view.js asks for it); without one, in the
 * colours of the boxes in the video. A black jersey cannot be seen on charcoal, nor a white one
 * on white: there its edge, its lines and its text take a shade that can.
 * [name, colour, the shade on charcoal, the shade on white] */
const JERSEYS = {
  white: [["흰색", "White"], "#f4f4f4", "", "#858585"], gray: [["회색", "Gray"], "#9b9b9b", "", "#6f6f6f"], black: [["검은색", "Black"], "#262626", "#ababab", ""],
  red: [["빨간색", "Red"], "#d23b34", "#f0736b", ""], orange: [["주황색", "Orange"], "#ef8433", "", "#c25f10"], yellow: [["노란색", "Yellow"], "#f3d33f", "", "#957600"],
  green: [["초록색", "Green"], "#2f9e58", "#4cc279", ""], sky: [["하늘색", "Light blue"], "#62bdec", "", "#2482b5"], blue: [["파란색", "Blue"], "#3767dc", "#7d9ffb", ""],
  navy: [["남색", "Navy"], "#26376f", "#8c9fe0", ""], purple: [["보라색", "Purple"], "#7e4bbf", "#b48ce8", ""], pink: [["분홍색", "Pink"], "#f08db8", "", "#c2467f"],
};
/* The small circles beside the names and the marks on the video bar, [fill, edge]: a shirt that melts
 * into the page would leave a hollow ring, which looks smaller than a filled circle. So black and white
 * become a gray that stands out, and gray a blue-gray that is not taken for either. The edge of black
 * and white is that blue-gray too; a coloured shirt keeps an edge of its own colour. */
const MARKS = {
  dark: { white: ["#f4f4f4", "#8fa9c4"], black: ["#6a6a6a", "#8fa9c4"], navy: ["#43569b", "#8c9fe0"], gray: ["#8fa9c4", "#8fa9c4"] },
  light: { white: ["#d9d9d9", "#7393b3"], gray: ["#7393b3", "#7393b3"] },
};
const PLAIN = { home: "#ffdc56", away: "#7896ff" };
const TEAM_COLOR = { ...PLAIN };                           // for lines and text
const TEAM_FILL = { ...PLAIN }, TEAM_INK = { home: "#10161e", away: "#10161e" };
const DARK = ["black", "red", "green", "blue", "navy", "purple"];      // a white number is easier to read on these
let jerseys = {};
function paintTeams(colors = jerseys) {
  jerseys = colors || {};
  const light = document.documentElement.dataset.theme === "light", root = document.documentElement.style;
  for (const side of ["home", "away"]) {
    const [, fill, onDark, onLight] = JERSEYS[jerseys[side]] || [];
    TEAM_FILL[side] = fill || PLAIN[side];
    TEAM_COLOR[side] = onDark || TEAM_FILL[side];                      // the court is charcoal in both looks
    TEAM_INK[side] = DARK.includes(jerseys[side]) ? "#ffffff" : "#10161e";
    const [mark, edge] = MARKS[light ? "light" : "dark"][jerseys[side]] || [fill, (light ? onLight : onDark) || fill];
    for (const [name, value] of [["", fill], ["-mark", mark], ["-line", edge], ["-court", fill && TEAM_COLOR[side]], ["-ink", fill && TEAM_INK[side]]]) {
      if (value) root.setProperty(`--${side}${name}`, value); else root.removeProperty(`--${side}${name}`);
    }
  }
  if (state.selectedPlay) renderPlayFrame(state.t);
}
document.addEventListener("theme", () => paintTeams());

/* ------------------------------------------------------------------ 1. API */
async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    let detail = `${res.status}`;
    try {
      const body = await res.json();
      detail = body.detail || JSON.stringify(body);
    } catch (_) { /* keep status */ }
    throw new Error(detail);
  }
  const type = res.headers.get("content-type") || "";
  return type.includes("application/json") ? res.json() : res.text();
}

function toast(message, kind = "") {
  const wrap = $("#toastWrap");
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 5200);
}

const fmtTime = (seconds) => {
  seconds = Math.max(0, Number(seconds) || 0);
  const tenths = Math.round(seconds * 10), hours = Math.floor(tenths / 36000), minutes = Math.floor(tenths / 600) % 60;
  const sec = ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${sec}` : `${minutes}:${sec}`;
};
// hh:mm:ss.s, for times that are typed in; parseTimeToSec reads it back
const fmtClock = (seconds) => {
  const tenths = Math.round(Math.max(0, Number(seconds) || 0) * 10);
  const two = (number) => String(Math.floor(number)).padStart(2, "0");
  return `${two(tenths / 36000)}:${two((tenths / 600) % 60)}:${two((tenths / 10) % 60)}.${tenths % 10}`;
};
// Moments of a quarter are shown in the time of the video that is playing. In the app that is
// the quarter itself; the shared page (js/shared.js) plays the whole game from YouTube.
const shownTime = (seconds, quarter) => window.courtClock?.shown(seconds, quarter) ?? seconds;
const fmtMoment = (seconds, quarter) => fmtTime(shownTime(seconds, quarter));
const momentClock = (seconds) => fmtClock(shownTime(seconds));
function readMoment(text) {                       // a moment that was typed in; null after saying what is wrong
  const typed = parseTimeToSec(text);
  if (typed === null || Number.isNaN(typed)) {
    toast("시간 형식을 확인하세요 (예: 00:01:13.6 또는 1:13.6)", "error");
    return null;
  }
  const time = window.courtClock ? window.courtClock.read(typed) : typed;
  if (time === null) toast("이 쿼터에 없는 시간입니다. 유튜브 영상의 시간으로 입력하세요", "error");
  return time;
}
const pct = (value) => `${Math.round((Number(value) || 0) * 100)}%`;

/* ----------------------------------------------------------- 2. boot / jobs */
async function boot() {
  bindUi();
  try {
    const status = await api("/api/health");
    state.health = status;
    const chip = $("#systemChip");
    chip.textContent = status.cuda_available
      ? `CUDA OK · ${status.devices.length} GPU`
      : "CPU 모드 (CUDA 없음)";
    chip.className = `chip ${status.cuda_available ? "good" : "warn"}`;
    renderGpuPills(status.devices);
  } catch (err) {
    toast(`API 연결 실패: ${err.message}`, "error");
  }
  await loadRoster();
  await loadPlaybook();
  drawCourt();
  await watch();
}

function renderGpuPills(devices) {
  const wrap = $("#gpuPills");
  if (!devices || !devices.length) {
    wrap.innerHTML = `<div class="gpu-pill idle"><span class="dot"></span>CPU 전용</div>`;
    return;
  }
  wrap.innerHTML = devices.slice(0, 2).map((device) => {
    const use = Math.round(device.utilization_pct || 0), busy = use >= GPU_BUSY;
    const free = ((device.free_memory_mb ?? device.total_memory_mb - device.used_memory_mb) / 1024).toFixed(1);
    return `<div class="gpu-pill ${busy ? "running" : "idle"}" data-gpu="${device.index}" title="${escapeHtml(device.name)}">
      <span class="dot"></span><span translate="no">GPU ${device.index}</span> <span>${busy ? `사용 중 ${use}%` : "대기"}</span> <b>${free}GB<span class="gpu-free"> <span>여유</span></span></b>
    </div>`;
  }).join("");
}
const GPU_BUSY = 15;                                      // %: the screen alone takes a few
setInterval(async () => {
  if (document.hidden || !state.health || document.body.classList.contains("shared")) return;
  try { renderGpuPills((await api("/api/health")).devices); } catch (_) { /* asked again soon */ }
}, 10000);

async function loadRoster() {
  state.roster = await api("/api/roster");
  fillEventPlayers();
}

const QUARTER_IS = { created: "준비됨", uploading: "가져오는 중", queued: "대기 중", running: "분석 중", calibrating: "코트 설정 필요", completed: "완료", failed: "실패", cancelled: "중단됨" };

// home.js shows them on the first page
async function loadJobs() {
  const list = (await api("/api/jobs")).jobs || [];
  document.dispatchEvent(new CustomEvent("jobs", { detail: list }));
  return list;
}

/* --------------------------------------------------------- 3. ingestion */
function bindAdding() {
  $$("#sourceTabs .seg").forEach((btn) => btn.addEventListener("click", () => {
    $$("#sourceTabs .seg").forEach((button) => button.classList.toggle("active", button === btn));
    const src = btn.dataset.source;
    $("#paneFile").classList.toggle("hidden", src !== "file");
    $("#paneYoutube").classList.toggle("hidden", src !== "youtube");
  }));

  const dz = $("#dropzone");
  const input = $("#fileInput");
  dz.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    if (input.files[0]) setPickedFile(input.files[0]);
  });
  ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (event) => {
    event.preventDefault(); dz.classList.add("drag");
  }));
  ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (event) => {
    event.preventDefault(); dz.classList.remove("drag");
  }));
  dz.addEventListener("drop", (event) => {
    const file = event.dataTransfer.files[0];
    if (file) setPickedFile(file);
  });
  $("#startBtn").addEventListener("click", startAnalysis);
  $("#newJobBtn").addEventListener("click", () => $("#addSheet").showModal());
  $("#jobRename").addEventListener("click", renameJob);
  $("#jobDelete").addEventListener("click", () => deleteJob(state.job));
}

function bindUi() {
  if ($("#addSheet")) bindAdding();                // not on the shared page: nothing of analysing there

  // the shared page (shared.js): its game list, and corrections somebody else made
  document.addEventListener("open-job", (event) => openJob(event.detail));
  document.addEventListener("show-moment", async ({ detail: { job, t } }) => {      // review.js
    if (state.jobId !== job) await openJob(job);
    setTab("review");
    seekTo(t, REWIND_S);
    $("#video").scrollIntoView({ block: "center", behavior: "smooth" });
  });
  document.addEventListener("result-changed", resultChanged);
  document.addEventListener("say", ({ detail }) => (detail.done ? toast(detail.done, "ok") : toast(detail, "error")));
  $("#refreshBtn").addEventListener("click", () => boot());

  $$("#mainTabs .tab").forEach((tab) => tab.addEventListener("click", () => setTab(tab.dataset.tab)));
  $("#overlayToggle").addEventListener("change", updateVideoSource);
  ["timeupdate", "seeked"].forEach((ev) => $("#video").addEventListener(ev, () => followVideo()));

  $("#eventFilter").addEventListener("change", (event) => {
    state.eventFilter = event.target.value;
    renderEvents();
  });
  $$("#teamFilter .seg").forEach((btn) => btn.addEventListener("click", () => {
    showTeam(btn.dataset.team);
    renderEvents();
  }));
  $("#addEventBtn").addEventListener("click", () => {
    if ($("#eventForm").classList.contains("hidden") || state.editing) openEventForm();
    else $("#eventForm").classList.add("hidden");
  });
  $("#evTeam").addEventListener("change", () => { fillEventPlayers(); fillHelper(); });
  $("#evType").addEventListener("change", () => fillHelper());
  $("#evPlayer").addEventListener("change", () => fillHelper());
  $("#runNow").addEventListener("click", () => openJob($("#runNow").dataset.job));
  $("#cancelEvent").addEventListener("click", () => $("#eventForm").classList.add("hidden"));
  $("#eventForm").addEventListener("submit", submitEvent);
  bindGameBox();

  $("#lineupToggle").addEventListener("click", () => showLineups($("#lineupBody").classList.contains("hidden")));
  $("#lineupBody").addEventListener("submit", saveLineups);
  $("#calibToggle").addEventListener("click", () => {
    const body = $("#calibBody");
    body.classList.toggle("hidden");
    const open = !body.classList.contains("hidden");
    $("#calibToggle").textContent = open ? "닫기" : "열기";
    if (open) suggestFrames();
  });
  $("#calibTime").addEventListener("input", (event) => {
    state.calib.time = Number(event.target.value);
    $("#calibTimeLabel").textContent = fmtTime(state.calib.time);
  });
  $("#calibGrab").addEventListener("click", grabCalibrationFrame);
  const wrap = $("#calibImageWrap");
  wrap.addEventListener("pointerdown", calibPointerDown);
  wrap.addEventListener("pointermove", calibPointerMove);
  wrap.addEventListener("pointerup", calibPointerUp);
  wrap.addEventListener("pointerleave", () => $("#calibLoupe").classList.add("hidden"));
  $("#calibMap").addEventListener("click", (event) => {
    // nearest marking wins: neighbours are less than a metre apart
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform($("#calibMap").getScreenCTM().inverse());
    const dist = (mark) => Math.hypot(mark.x - at.x, 15 - mark.y - at.y);
    const best = [...(state.court?.landmarks || [])].sort((first, second) => dist(first) - dist(second))[0];
    if (best && dist(best) < 1.5) { state.calib.pick = best.id; drawCalibration(); }
  });
  $("#calibUndo").addEventListener("click", () => { state.calib.points.pop(); calibChanged(); });
  $("#calibReset").addEventListener("click", () => { state.calib.points = []; calibChanged(); });
  $("#calibSave").addEventListener("click", saveCalibration);
  $("#calibReanalyze").addEventListener("click", reanalyze);
  $("#gameStart").addEventListener("click", () => startSections());
  $("#gameStop").addEventListener("click", stopAnalysis);
  $("#gameBack").addEventListener("click", () => openJob(state.job.game_id));
  $("#addSection").addEventListener("click", addSection);
  $("#reanalyzeBtn").addEventListener("click", reanalyze);
  $("#reanalyzeDone").addEventListener("click", reanalyze);
  $("#updateBtn").addEventListener("click", quickUpdate);
  $("#boardToggle").checked = localStorage.getItem("board") === "1";
  $("#boardToggle").addEventListener("change", (event) => {
    localStorage.setItem("board", event.target.checked ? "1" : "0");
    renderPlayFrame(state.t);
  });
  $("#playVideoToggle").checked = localStorage.getItem("playVideo") !== "0";
  $("#playBoxesToggle").checked = localStorage.getItem("playBoxes") !== "0";
  [["#playVideoToggle", "playVideo"], ["#playBoxesToggle", "playBoxes"]].forEach(([id, key]) =>
    $(id).addEventListener("change", (event) => {
      localStorage.setItem(key, event.target.checked ? "1" : "0");
      state.playing = false;
      $("#playBtn").textContent = "▶ 재생";
      syncPlayVideo();
      renderPlayFrame(state.t);
    }));
  // a paused video catches up with the court once it has loaded or finished a jump
  ["loadedmetadata", "seeked"].forEach((eventName) => $("#playVideo").addEventListener(eventName, () => {
    if (!state.playing) syncPlayVideo();
    else if (eventName === "loadedmetadata" && playVideoOn()) startPlayVideo();
  }));
  $("#playVideo").addEventListener("click", togglePlayback);
  $("#boardPrev").addEventListener("click", () => stepBoard(-1));
  $("#boardNext").addEventListener("click", () => stepBoard(1));
  $("#namesBtn").addEventListener("click", openNames);
  $("#namesRows").addEventListener("click", namesClick);
  $("#namesForm").addEventListener("submit", saveNames);
  $("#namesSheet").addEventListener("click", (event) => { if (event.target.closest("[data-close]")) { state.namesDone = true; $("#namesSheet").close(); } });
  // closed in any other way than "cancel": what was typed is not lost
  $("#namesSheet").addEventListener("close", () => { if (!state.namesDone && namesChanged()) saveNames(); });
  $("#notesTodo").addEventListener("click", ({ target }) => { if (target.dataset.note) followNote(target.dataset.note); });
  $("#quarterNav").addEventListener("click", ({ target }) => {
    const button = target.closest("[data-quarter]");
    if (button && button.dataset.quarter !== state.jobId) openJob(button.dataset.quarter);
  });
  $("#stopBtn").addEventListener("click", stopAnalysis);
  document.addEventListener("delete-job", ({ detail }) => deleteJob(detail));
  $("#brand").addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || document.body.classList.contains("shared")) return;
    event.preventDefault();
    goHome();
  });
  setupPlayEdit();
  $$(".info").forEach(openOnHover);
  // touch screens have no hover: tap (i) to open it, tap anywhere to close it
  document.addEventListener("click", (event) => $$(".info").forEach((el) =>
    el.classList.toggle("open", el.contains(event.target) && !el.classList.contains("open"))));

  $("#playBtn").addEventListener("click", togglePlayback);
  $("#trailToggle").addEventListener("change", () => renderPlayFrame(state.t));
  $("#playSpeed").addEventListener("change", (event) => { state.speed = Number(event.target.value); $("#playVideo").playbackRate = state.speed; });
  $("#playScrub").addEventListener("input", (event) => {
    state.playing = false;
    $("#playBtn").textContent = "▶ 재생";
    state.t = Number(event.target.value);
    renderPlayFrame(state.t);
  });
  $("#savePlayBtn").addEventListener("click", savePlay);
  $("#exportSvgBtn").addEventListener("click", () => {
    if (!state.selectedPlay) return toast("플레이를 먼저 선택하세요", "error");
    window.open(`/api/jobs/${state.jobId}/plays/${state.selectedPlay.id}/svg`, "_blank");
  });
  $("#csvBtn").addEventListener("click", (event) => {
    if (!state.jobId) event.preventDefault();
  });
}

function setPickedFile(file) {
  state.pickedFile = file;
  $("#fileLabel").textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)}MB`;
}

function parseTimeToSec(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  if (/^\d{6}$/.test(text)) {
    const hh = Number(text.slice(0, 2));
    const mm = Number(text.slice(2, 4));
    const ss = Number(text.slice(4, 6));
    if (mm >= 60 || ss >= 60) return NaN;
    return hh * 3600 + mm * 60 + ss;
  }
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text);
  const parts = text.split(":");
  if (parts.length < 2 || parts.length > 3) return NaN;
  const nums = parts.map((part) => Number(part));
  if (nums.some((number) => !Number.isFinite(number) || number < 0)) return NaN;
  if (parts.length === 2) {
    const [mm, ss] = nums;
    if (ss >= 60) return NaN;
    return mm * 60 + ss;
  }
  const [hh, mm, ss] = nums;
  if (mm >= 60 || ss >= 60) return NaN;
  return hh * 3600 + mm * 60 + ss;
}

async function startAnalysis() {
  const source = $("#sourceTabs .seg.active").dataset.source;
  const targetFps = Number($("#targetFps").value);
  const startRaw = $("#trimStart").value;
  const parsedStart = parseTimeToSec(startRaw);
  if (Number.isNaN(parsedStart)) {
    return toast("시작 시간 형식을 확인하세요 (예: 00:05:30 또는 000530)", "error");
  }
  const startSec = parsedStart ?? 0;
  const endRaw = $("#trimEnd").value;
  const endSec = parseTimeToSec(endRaw);
  if (Number.isNaN(endSec)) {
    return toast("끝 시간 형식을 확인하세요 (예: 00:11:00 또는 001100)", "error");
  }
  if (endSec !== null && endSec <= startSec) {
    return toast("분석 끝 시간은 시작 시간보다 뒤여야 합니다", "error");
  }
  const blurThreshold = Number($("#blurThreshold").value) || 55;
  const sharpWindow = Number($("#sharpWindow").value) || 3;

  try {
    if (source === "file") {
      if (!state.pickedFile) return toast("먼저 .mp4 / .mov 파일을 선택하세요", "error");
      const stay = (event) => event.preventDefault();  // leaving would cut the upload off
      window.addEventListener("beforeunload", stay);
      try {
        await uploadFile(state.pickedFile, { startSec, endSec, targetFps, blurThreshold, sharpWindow });
      } finally {
        window.removeEventListener("beforeunload", stay);
        document.dispatchEvent(new CustomEvent("upload", { detail: null }));
      }
    } else {
      const url = $("#ytUrl").value.trim();
      if (!url) return toast("YouTube 주소를 입력하세요", "error");
      const body = {
        url,
        title: $("#ytTitle").value.trim() || null,
        half_or_full: $("#ytWindow").value,
        start_sec: startSec || null,
        end_sec: endSec,
        target_fps: targetFps,
        blur_threshold: blurThreshold,
        sharpness_window: sharpWindow,
        calibrate_first: $("#calibFirst").checked,
        full_game: $("#fullGame").checked,
      };
      toast("YouTube 영상 정보를 확인하는 중…", "working");
      const res = await api("/api/jobs/youtube", { method: "POST", body: JSON.stringify(body) });
      toast(`내려받기 시작 · ${res.youtube.title}`, "ok");
      openJob(res.job.id, { autoWatch: true });
    }
  } catch (err) {
    toast(`시작 실패: ${err.message}`, "error");
  }
}

async function uploadFile(file, opts) {
  const CHUNK = 8 * 1024 * 1024;
  const init = await api("/api/uploads/init", {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      size_bytes: file.size,
      chunk_size: CHUNK,
      start_sec: opts.startSec,
      end_sec: opts.endSec,
      target_fps: opts.targetFps,
      blur_threshold: opts.blurThreshold,
      sharpness_window: opts.sharpWindow,
      title: $("#fileTitle").value.trim() || file.name.replace(/\.[^.]+$/, ""),
      calibrate_first: $("#calibFirst").checked,
      full_game: $("#fullGame").checked,
    }),
  });
  $("#uploadBarWrap").classList.remove("hidden");
  let offset = 0;
  const started = Date.now();
  while (offset < file.size) {
    const slice = file.slice(offset, offset + CHUNK);
    const res = await fetch(`/api/uploads/${init.upload_id}/chunk?offset=${offset}`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: slice,
    });
    if (!res.ok) throw new Error(`업로드 실패 (${res.status})`);
    offset += slice.size;
    const ratio = offset / file.size;
    $("#uploadBar").style.width = `${ratio * 100}%`;
    document.dispatchEvent(new CustomEvent("upload", { detail: ratio }));
    const mbps = offset / 1024 / 1024 / Math.max((Date.now() - started) / 1000, 0.001);
    $("#uploadProgress").textContent = `${(ratio * 100).toFixed(0)}% · ${mbps.toFixed(1)}MB/s`;
  }
  const job = await api(`/api/uploads/${init.upload_id}/complete`, { method: "POST" });
  toast(job.status === "uploading" ? "업로드 완료 · 먼저 영상 형식을 바꿉니다" : job.status === "calibrating" ? "업로드 완료 · 이제 코트를 설정해 주세요" : "업로드 완료 · 분석을 시작합니다", "ok");
  $("#uploadBar").style.width = "0%";
  $("#uploadProgress").textContent = "";
  $("#uploadBarWrap").classList.add("hidden");
  openJob(job.id, { autoWatch: true });
}

/* -------------------------------------------------------- 4. job progress */
async function openJob(jobId, opts = {}) {
  state.jobId = jobId;
  document.dispatchEvent(new CustomEvent("job-opened", { detail: jobId }));
  state.cardDismissed = false;
  state.jobActive = false;
  state.result = null;
  state.game = null;
  $("#gameCard").classList.add("hidden");
  $("#gameBar").classList.add("hidden");
  ["#quarterHead", "#quarterTabs"].forEach((selector) => $(selector).classList.add("hidden"));
  document.body.classList.remove("has-result");
  state.quarters = null;
  resetCalibration();
  $("#addSheet")?.close();
  ["#jobCard", "#mainTabs", "#tabReview", "#tabPlaybook"].forEach((selector) => $(selector).classList.add("hidden"));
  document.body.classList.add("job-open");
  $("#opening").classList.remove("hidden");
  let data;
  try { data = await api(`/api/jobs/${jobId}`); } catch (err) {
    if (jobId === state.jobId) $("#opening").classList.add("hidden");
    throw err;
  }
  if (jobId !== state.jobId) return;                // another one was opened meanwhile, or none
  state.job = data.job;
  state.calib.anchors = data.calibration || [];
  renderCalibrationAnchors();
  openLineups(jobId);
  const whole = state.job.kind === "game";
  $("#calibReanalyze").classList.toggle("hidden", whole);
  $("#gameBar").classList.toggle("hidden", !state.job.game_id);
  if (whole) {
    ["#jobCard", "#tabReview", "#tabPlaybook"].forEach((selector) => $(selector).classList.add("hidden"));
    $("#gameCard").classList.remove("hidden");
    $("#gameTitle").textContent = state.job.title || state.job.filename;
    $("#sectionStill").removeAttribute("src");
    // nothing of the game that was open before, and no button before its state is known
    ["#gameStart", "#gameStop", "#gameGrid", "#gameBox", "#addSection", "#gameScanWrap"].forEach((selector) => $(selector).classList.add("hidden"));
    $(".section-still").classList.add("hidden");
    $("#gameNote").textContent = "불러오는 중…";
    $("#gameNote").classList.add("working");
    $("#opening").classList.add("hidden");
    return watch();
  }
  $("#jobTitle").textContent = state.job.title || state.job.filename;
  nameVideo();
  $("#jobMeta").innerHTML = `
    <span>${state.job.source === "youtube" ? "YouTube" : "업로드"}</span>
    <span>${state.job.width || "?"}×${state.job.height || "?"}</span>
    <span>분석 FPS ${state.job.fps ? state.job.fps.toFixed(1) : state.job.target_fps ? state.job.target_fps : "원본"}</span>
    <span>${state.job.size_bytes ? (state.job.size_bytes / 1024 / 1024).toFixed(0) + "MB" : ""}</span>
    <span>${state.job.id}</span>`;
  state.resultAt = state.job.finished_at;
  state.canUpdate = !!data.can_update;
  $("#updateBtn").classList.toggle("hidden", !state.canUpdate || state.jobActive);
  if (data.has_result) {
    await loadResult(jobId);
  }
  if (jobId !== state.jobId) return;
  $("#opening").classList.add("hidden");
  await watch();
}

// One loop follows the job list and the open job for as long as the page is
// open, so a run that starts after an earlier result is never missed.
const isActive = (status) => ["created", "uploading", "queued", "running"].includes(status);
let watchTimer = null;
async function watch() {
  const id = state.jobId;
  document.body.classList.toggle("job-open", Boolean(id));
  try {
    const [jobs, progress] = await Promise.all([
      loadJobs(), id ? api(`/api/jobs/${id}/progress`) : null]);
    showRunning(jobs);
    window.courtQueue?.(jobs);
    if (id && id === state.jobId) await updateProgress(progress, jobs.find((job) => job.id === id));
  } catch (_) { /* server restarting: keep trying */ }
  clearTimeout(watchTimer);
  watchTimer = setTimeout(watch, 2000);
}

// 3725 -> "01:02:05"
const hms = (seconds) => {
  const whole = Math.max(0, Math.round(seconds));
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60].map((number) => String(number).padStart(2, "0")).join(":");
};

// The running analysis in the top bar, whatever is open below.
const PAGE_TITLE = document.title;
function showRunning(jobs) {
  const run = jobs.find((job) => job.status === "running" && job.kind !== "game");
  $("#runNow").classList.toggle("hidden", !run);
  $(".topbar").classList.toggle("busy", Boolean(run));
  const done = Math.min(100, run?.progress || 0);
  document.title = run ? `${Math.floor(done)}% · ${PAGE_TITLE}` : PAGE_TITLE;
  if (!run) return;
  const spent = run.started_at ? Math.max(0, (Date.now() - Date.parse(run.started_at)) / 1000) : 0;
  $("#runNow").dataset.job = run.id;
  // "game · 1Q": a long game name may be cut short, the quarter never
  const [, name, part] = (run.title || run.filename).match(/^(.*) · ([^·]{1,8})$/) || [null, run.title || run.filename, ""];
  $("#runName").textContent = name;
  $("#runPart").textContent = part;
  $("#runPct").textContent = `${Math.floor(done)}%`;
  $("#runBar").style.width = `${done}%`;
  $("#runTime").textContent = spent ? `경과 ${hms(spent)}` : "";
  // the steps are not equally fast, so only a round number, and none at the start
  const left = (spent / done) * (100 - done) / 60;
  $("#runLeft").textContent = done >= 10 && spent > 60 && done < 100 ? `약 ${Math.max(1, left < 10 ? Math.round(left) : Math.round(left / 5) * 5)}분 남음` : "";
}

async function updateProgress(now, job) {
  if (!now || !job || now.id !== state.jobId) return;
  if (job.kind === "game") return updateGame(now.id);
  // a run finished since the result on screen was loaded
  if (job.finished_at && job.finished_at !== state.resultAt) {
    state.resultAt = job.finished_at;
    await loadResult(now.id);
    if (now.id !== state.jobId) return;
  }
  // `job.status` turns queued/running before the live progress does
  const active = isActive(now.status) || isActive(job.status);
  const starting = active && !isActive(now.status);
  // a run cut off by a server restart keeps its old status but has no live GPUs
  const stalled = active && !starting && !now.gpus?.length && ["queued", "running"].includes(now.status);
  const shown = stalled ? "중단됨" : starting ? "queued" : (now.stage || now.status);
  $("#jobStage").textContent = shown;
  $("#jobBar").style.width = `${starting ? 0 : Math.min(100, now.progress || 0)}%`;
  $("#jobMessage").textContent = (stalled
    ? ["서버가 다시 시작되어 분석이 중단되었습니다. 재분석을 눌러 주세요"]
    : [starting ? "재분석을 준비하는 중" : now.message,
       active && now.eta_s ? `남은 시간 ~${hms(now.eta_s)}` : "",
       now.status === "running" && job.status === "queued" ? "이 분석이 끝나면 재분석이 이어집니다" : "",
       active && state.result?.job_id === now.id ? "아래는 이전 분석 결과입니다" : ""])
    .filter(Boolean).join(" · ");
  ["#jobMessage", "#jobStage"].forEach((selector) => $(selector).classList.toggle("working", active && !stalled));
  $("#jobMessage").title = active && now.stage === "detect"
    ? "트랙: 한 사람을 끊김 없이 따라간 한 구간입니다. 가려지거나 화면을 나가면 새 트랙이 되므로 선수 수보다 훨씬 많습니다. 끝에 선수별로 합칩니다" : "";
  const canStop = [now.status, job.status].some((status) => status === "queued" || status === "running");
  $("#stopBtn").classList.toggle("hidden", !canStop);
  $("#stopBtn").disabled = now.stage === "stopping";
  $("#updateBtn").classList.toggle("hidden", active || !state.canUpdate);
  $("#reanalyzeDone").classList.toggle("hidden", active);       // the progress card has its own
  if (state.stopping === now.id && !canStop) {
    state.stopping = null;
    toast(state.result?.job_id === now.id ? "분석을 중단했습니다 · 이전 결과를 유지합니다" : "분석을 중단했습니다", "ok");
  }
  const wasActive = state.jobActive;
  state.jobActive = active;
  const calibrating = now.status === "calibrating" && !active;
  $("#jobCard").classList.toggle("hidden", state.cardDismissed || calibrating || (!active && now.status === "completed"));
  if (calibrating !== state.calibrating) placeCalibration(calibrating);
  const grid = $("#gpuGrid");
  if (now.gpus && now.gpus.length) {
    grid.innerHTML = now.gpus.map((card) => {
      const status = card.status?.status || "idle";
      const value = Math.round((card.status?.progress || 0) * 100);
      return `<div class="gpu-card">
        <div class="g-head"><span class="g-name">${card.device} · ${escapeHtml(card.name)}</span>
          <span class="chip ${status === "running" ? "good" : status === "error" ? "bad" : ""}">${status}</span></div>
        <div class="g-stage">${escapeHtml(card.stage || card.status?.detail || "")}</div>
        <div class="g-bar"><i style="width:${value}%"></i></div>
      </div>`;
    }).join("");
  }
  if (wasActive && now.status === "failed") {
    toast(`분석 실패: ${now.error || now.message}`, "error");
  }
}

/* -------------------------------------------------- who plays for which team */
const lineupText = (players) => players.map((player) => `${player.number} ${player.name}`.trim()).join("\n");

// "8 홍길동" or "#8", one a line; also "2, 8, 10" on one line
function parseLineup(text) {
  const out = [];
  for (const line of text.split("\n").map((row) => row.trim()).filter(Boolean)) {
    const parts = /^[#\d\s,]+$/.test(line) ? line.split(/[\s,]+/).filter(Boolean) : [line];
    for (const part of parts) {
      const match = part.match(/^#?(\d{1,2})(?:[\s,.:]+(.*))?$/);
      if (!match) throw new Error(`명단을 읽을 수 없습니다: ${part}`);
      out.push({ number: Number(match[1]), name: (match[2] || "").trim() });
    }
  }
  return out;
}

function showLineups(open) {
  $("#lineupBody").classList.toggle("hidden", !open);
  $("#lineupToggle").textContent = open ? "닫기" : "열기";
  $("#lineupToggle").setAttribute("aria-expanded", open);
}

function fillLineups(view) {
  const rows = view.lineups.length ? view.lineups : view.suggested;
  [0, 1].forEach((side) => {
    $(`#lineupTeam${side}`).value = rows[side]?.team || "";
    $(`#lineupList${side}`).value = lineupText(rows[side]?.players || []);
  });
  $("#lineupGuess").classList.toggle("hidden", !!view.lineups.length || !rows.some((lineup) => lineup.players.length));
  $("#lineupChip").textContent = view.lineups.length
    ? view.lineups.map((lineup, index) => `${lineup.team || (index ? "Away" : "Home")} ${lineup.players.length}`).join(" · ") : "미입력";
}

async function openLineups(jobId) {
  $("#lineupCard").classList.add("hidden");
  showLineups(false);
  try {
    const view = await api(`/api/jobs/${jobId}/lineups`);
    if (jobId !== state.jobId) return;
    fillLineups(view);
    $("#lineupCard").classList.remove("hidden");
  } catch (err) { toast(err.message, "error"); }
}

async function saveLineups(ev) {
  ev.preventDefault();
  const id = state.jobId;
  try {
    const lineups = [0, 1].map((side) => ({ team: $(`#lineupTeam${side}`).value.trim(), players: parseLineup($(`#lineupList${side}`).value) }));
    const view = await api(`/api/jobs/${id}/lineups`, { method: "PUT", body: JSON.stringify({ lineups }) });
    toast(view.lineups.length ? "명단을 저장했습니다 · 다음 분석부터 쓰입니다" : "명단을 비웠습니다", "ok");
    if (id === state.jobId) { fillLineups(view); showLineups(false); }
  } catch (err) { toast(err.message, "error"); }
}

/* ------------------------------------------------- whole game: its quarters */
const shortTime = (seconds) => {
  const rounded = Math.round(seconds * 10) / 10, minutes = Math.floor(rounded / 60), sec = Math.round((rounded - 60 * minutes) * 10) / 10;
  const hours = Math.floor(minutes / 60), left = hours ? `${hours}:${String(minutes % 60).padStart(2, "0")}` : minutes;
  return `${left}:${sec < 10 ? "0" : ""}${sec}`;
};
const cutsText = (cuts) => (cuts || []).map(([start, end]) => `${shortTime(start)}-${shortTime(end)}`).join(", ");

function parseCuts(text) {
  return text.split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
    const ends = part.split(/[-–~]/).map((end) => parseTimeToSec(end));
    if (ends.length !== 2 || ends.some((end) => end === null || Number.isNaN(end))) throw new Error("타임아웃은 8:39-9:37처럼 입력하세요");
    return ends;
  });
}

async function updateGame(id) {
  const game = await api(`/api/jobs/${id}/sections`);
  if (id !== state.jobId) return;
  const jobs = game.sections.map((section) => section.job).filter(Boolean);
  const done = jobs.filter((job) => job.points).length;
  const busy = jobs.some((job) => isActive(job.status));
  $("#gameScanWrap").classList.toggle("hidden", !game.scanning);
  $("#gameScanBar").style.width = `${game.progress}%`;
  const finished = !game.scanning && jobs.length > 0 && jobs.length === game.sections.length && jobs.every((job) => job.status === "completed");
  $("#gameNote").textContent = finished ? "모든 쿼터 분석이 끝났습니다. 쿼터를 열면 영상과 플레이를 볼 수 있습니다." : game.converting ? "이 영상은 분석기가 읽지 못하는 형식이라 먼저 변환하는 중입니다… (긴 경기는 20분쯤 걸립니다)"
    : game.scanning ? "점수판을 읽어 쿼터와 타임아웃을 찾는 중입니다… (몇 분 걸립니다)"
    : game.error ? `쿼터를 찾지 못했습니다: ${game.error}`
    : !game.readable ? "점수판을 읽을 수 없습니다. 영상을 보며 쿼터마다 시작과 끝 시간을 직접 입력해 주세요."
    : "시간을 확인하고 필요하면 고치세요. 그다음 아래에서 코트를 맞추고 분석을 시작하세요.";
  $("#gameNote").classList.toggle("working", Boolean(game.converting || game.scanning));
  ["#gameGrid", "#addSection"].forEach((selector) => $(selector).classList.toggle("hidden", game.scanning));
  $("#gameStart").classList.toggle("hidden", game.scanning || jobs.length >= game.sections.length);
  $("#gameStart").textContent = jobs.length ? "남은 쿼터 모두 분석" : "모든 쿼터 분석";
  $("#gameStop").classList.toggle("hidden", !busy);
  if (state.stopping === id && !busy) { state.stopping = null; $("#stopBtn").disabled = false; toast("분석을 중단했습니다", "ok"); }
  const before = state.game;
  state.game = game;
  if (!before || JSON.stringify([before.sections, before.teams, before.board_turned]) !== JSON.stringify([game.sections, game.teams, game.board_turned])) renderSections();
  if (!game.scanning && !state.calibrating) placeCalibration(true);
  const key = JSON.stringify([jobs, game.teams]);
  $("#gameBox").classList.toggle("hidden", !done);
  $("#gameBoxTitle").textContent = (game.sections || []).every((section) => section.job?.status === "completed") ? "경기 전체 박스스코어" : "분석된 쿼터 박스스코어";
  if (done && key !== before?.key) {
    await showGameBox(id, game.teams);
    if (id !== state.jobId) return;
  }
  game.key = key;
}

const scoreOf = (names, home, away) => `<span class="score-line"><span translate="no">${escapeHtml(names?.home || "Home")}</span> <b>${home} : ${away}</b> <span translate="no">${escapeHtml(names?.away || "Away")}</span></span>`;

function renderSections() {
  if ($("#sectionRows").contains(document.activeElement) && document.activeElement.matches("input")) {
    state.game.sections = state.game.sections.slice();
    state.game.late = true;                    // redrawn when the typing is done
    return;
  }
  // whose points they are is said in the headings; only Home and Away over the scoreboard's
  // column while nothing tells which side of the scoreboard is whose
  const { teams, board_turned: turned } = state.game;
  const score = (points) => (points ? `${points[0]} : ${points[1]}` : "-");
  const board = (points) => score(points && turned ? [points[1], points[0]] : points);
  const sides = `${teams?.home || "Home"} : ${teams?.away || "Away"}`;
  $("#boardTeams").textContent = turned == null ? "Home : Away" : sides;
  $("#pointTeams").textContent = sides;
  $("#sectionRows").innerHTML = state.game.sections.map((section, index) => {
    const locked = section.job ? "disabled" : "";
    const field = (name, value, label) => `<input type="text" data-row="${index}" data-field="${name}" value="${value}" aria-label="${label}" ${locked} />`;
    // the scores and the button first: the times are seldom needed
    return `<tr>
      <td>${section.quarter}Q</td>
      <td class="score">${board(section.score)}</td><td class="score">${score(section.job?.points)}</td>
      <td>${section.job
        ? `<button class="btn ghost small" data-open="${section.job.id}">열기</button>
           <span class="chip ${isActive(section.job.status) ? "good" : section.job.status === "failed" ? "bad" : ""}">${QUARTER_IS[section.job.status] || section.job.status}${isActive(section.job.status) ? ` ${Math.round(section.job.progress)}%` : ""}</span>`
        : `<button class="btn ghost small" data-run="${section.quarter}" title="이 쿼터만 분석합니다">분석</button>
           <button class="icon-btn" data-drop="${index}">삭제</button>`}</td>
      <td>${field("start", shortTime(section.start), "시작")}</td><td>${field("end", shortTime(section.end), "끝")}</td>
      <td>${field("cuts", cutsText(section.cuts), "제외할 구간 (타임아웃)")}</td></tr>`;
  }).join("");
  $$("#sectionRows input").forEach((input) => {
    input.addEventListener("focus", () => showSectionStill(input.value));
    input.addEventListener("change", () => { showSectionStill(input.value); saveSections(); });
    input.addEventListener("blur", () => { if (state.game?.late) { state.game.late = false; setTimeout(renderSections); } });
  });
  $$("#sectionRows [data-open]").forEach((button) => button.addEventListener("click", () => openJob(button.dataset.open)));
  $$("#sectionRows [data-run]").forEach((button) => button.addEventListener("click", () => startSections([Number(button.dataset.run)])));
  $$("#sectionRows [data-drop]").forEach((button) => button.addEventListener("click", () =>
    saveSections(state.game.sections.filter((_, index) => index !== Number(button.dataset.drop)))));
}

function showSectionStill(text) {
  const timeS = parseTimeToSec(text.split(/[-–~,]/)[0]);
  if (timeS === null || Number.isNaN(timeS)) return;
  $(".section-still").classList.remove("hidden");            // no empty picture before a time is chosen
  $("#sectionStill").src = `/api/jobs/${state.jobId}/frame?t=${timeS}&width=640`;
  $("#sectionTime").textContent = shortTime(timeS);
}

async function saveSections(rows = null) {
  try {
    rows = rows || state.game.sections.map((section, index) => {
      if (section.job) return section;
      const value = (name) => $(`#sectionRows [data-row="${index}"][data-field="${name}"]`).value;
      const [start, end] = [parseTimeToSec(value("start")), parseTimeToSec(value("end"))];
      if ([start, end].some((timeS) => timeS === null || Number.isNaN(timeS))) throw new Error("시간은 8:39처럼 입력하세요");
      return { ...section, start, end, cuts: parseCuts(value("cuts")) };
    });
    state.game = await api(`/api/jobs/${state.jobId}/sections`, { method: "PUT", body: JSON.stringify({ sections: rows }) });
    toast("쿼터 시간을 저장했습니다", "ok");
    renderSections();
    return true;
  } catch (err) { toast(err.message, "error"); return false; }
}

function addSection() {
  const rows = state.game?.sections || [], last = rows[rows.length - 1], total = state.game?.duration_s || 0;
  const start = last ? last.end : 0;
  if (start >= total - 1) return toast("마지막 쿼터의 끝 시간을 먼저 줄이세요", "error");
  saveSections([...rows, { start, end: Math.min(start + 600, total), cuts: [] }]);
}

/* Asked before any analysis starts: a wrong court makes every shot wrong. */
async function courtIsFine() {
  if (!state.calib.anchors.length) {
    return confirm("코트를 맞추지 않으면 위치·2점/3점 구분·벤치 제외가 부정확합니다. 그래도 시작할까요?");
  }
  toast("코트 크기와 골대를 확인하는 중… (1분 이내)", "working");
  let court;
  try { court = await api(`/api/jobs/${state.jobId}/calibrate/check`); }
  catch (err) { return confirm("코트를 확인하지 못했습니다. 그래도 시작할까요?"); }
  if (court.sure) {
    toast(`코트 확인 완료 · 길이 약 ${court.length} m`, "ok");
    return true;
  }
  const ends = court.ends.length > 1 ? "양쪽" : court.ends[0] === "L" ? "왼쪽" : "오른쪽";
  return confirm(`코트가 확실하지 않습니다. ${ends} 골대 쪽이 보이는 프레임에서 페인트 모서리를 더 찍어 주세요. 그래도 지금 시작할까요?`);
}

async function startSections(only = null) {
  if (!await courtIsFine()) return;
  const buttons = $$("#gameStart, #sectionRows [data-run]");
  buttons.forEach((button) => { button.disabled = true; });
  toast("쿼터를 잘라 내는 중…", "working");
  try {
    await api(`/api/jobs/${state.jobId}/sections/start`, { method: "POST", body: JSON.stringify({ only }) });
    toast("분석을 시작합니다", "ok");
  } catch (err) { toast(err.message, "error"); }
  buttons.forEach((button) => { button.disabled = false; });
  await watch();
}

/* The whole game's numbers lead to their moments in every quarter. A row's id is the one
 * the server gives it (stats_playbook.merge_box_scores). */
const rowName = (player) => (String(player.player_id).startsWith("team:") ? "팀" : player.name === "Unassigned" ? "미지정" : player.name);
const otherSide = (team) => (team === "home" ? "away" : "home");
function gameRowOf(quarter, at, trackId, eventTeam, whole = false) {
  const track = trackId == null ? null : quarter.tracks.find((each) => each.track_id === trackId);
  const own = track?.team || eventTeam || "home", team = quarter.turned ? otherSide(own) : own;
  if (whole) return { team, id: `team:${team}` };
  if (!track) return { team, id: `game:${team}-unassigned:${team}` };
  if (track.player_id) return { team, id: track.player_id };
  return { team, id: track.jersey_number != null ? `game:${team}-${track.jersey_number}` : `game:${at}-track:${track.track_id}` };
}

// every moment of a row; with a column's key only those that count there
function gameMoments(id, key) {
  return (state.moments || []).flatMap((quarter, at) => quarter.events.filter((event) => (key ? STAT_EVENTS[key](event) : EVENT_LABEL[event.type] && event.type !== "pass")).filter((event) => {
    const who = key ? doer(event, key) : event.track_id ?? null, row = gameRowOf(quarter, at, who, event.team, ofTeam(event));
    if (!id.startsWith("total:")) return row.id === id;
    const team = event.team ? (quarter.turned ? otherSide(event.team) : event.team) : row.team;
    return id === `total:${team}`;
  }).map((event) => ({ event, quarter })));
}

const quarterName = (id) => { const section = state.game?.sections.find((each) => each.job?.id === id); return section ? `${section.quarter}Q` : ""; };

function gameOpenRow(row, id, name) {
  const open = state.gameOpen;
  if (open?.id !== id) return "";
  const list = gameMoments(id, open.key).map(({ event, quarter }) => {
    const help = !!open.key && helped(event, open.key), who = open.key ? doer(event, open.key) : event.track_id ?? null;
    const helper = help ? quarter.tracks.find((track) => track.track_id === event.track_id)?.jersey_number : null;
    return `<li><button class="btn ghost small" data-moment="${event.t}" data-quarter="${quarter.id}">▶ <span translate="no">${quarterName(quarter.id)}</span> ${fmtMoment(event.t, quarter.id)}</button>
      <span class="event-type ${eventTone(event.type)}">${eventLabel(event)}</span>
      <span class="muted">${isShot(event) && shotKind(event) !== "ft" ? shotKind(event) : ""}${helper != null ? ` #${helper}` : ""}</span>
      <select data-give="${event.id}" data-quarter="${quarter.id}" ${help ? "data-helper" : ""} aria-label="선수 선택"><option value="">${help ? "어시스트 없음" : "미지정"}</option>${
        teamOptions(quarter.tracks.find((track) => track.track_id === who)?.team || event.team, who, quarter.tracks)}</select></li>`;
  }).join("");
  return `<tr class="who-row"><td colspan="${STAT_COLUMNS.length + 1}">
    <p class="stat-head"><b>${name}</b> <b>${open.key ? STAT_COLUMNS.find(([column]) => column === open.key)[1] : ""}</b></p>
    <p class="hint">시간을 누르면 영상이 그 순간 조금 전부터 재생됩니다. 선수가 없거나 틀렸으면 여기서 선택하세요.</p>
    <ul class="who-list">${list || `<li class="hint">이 줄에 남은 플레이가 없습니다.</li>`}</ul></td></tr>`;
}

// play a moment of any quarter without leaving the table, or the page "Team stats" (with a title of its own)
function watchGame(quarter, time, title = "") {
  const video = $("#gameVideo");
  $("#gamePlayer").classList.remove("hidden");
  $("#gamePlayerTitle").textContent = title || `${quarterName(quarter)} ${fmtMoment(time, quarter)}`;
  state.gameAsk = { quarter, at: Math.max(0, time - REWIND_S) };
  if (video.dataset.quarter === quarter && video.readyState > 0) return playAsked();
  video.dataset.quarter = quarter;
  video.src = `/api/jobs/${quarter}/video/annotated`;
}
function playAsked() {
  const video = $("#gameVideo"), ask = state.gameAsk;
  if (!ask || video.dataset.quarter !== ask.quarter) return;
  state.gameAsk = null;
  video.currentTime = ask.at;
  video.play()?.catch?.(() => {});
}
function closeGamePlayer() {
  state.gameAsk = null;
  $("#gameVideo").pause();
  $("#gamePlayer").classList.add("hidden");
  document.dispatchEvent(new Event("player-closed"));
}

async function showGameBox(id, names) {
  const [box, { quarters }] = await Promise.all([api(`/api/jobs/${id}/stats`), api(`/api/jobs/${id}/moments`)]);
  if (id !== state.jobId) return;
  state.moments = quarters;
  renderGameBox(box, names);
}

function bindGameBox() {
  $("#gameVideo").addEventListener("loadedmetadata", playAsked);
  $("#gamePlayerClose").addEventListener("click", closeGamePlayer);
  document.addEventListener("job-opened", () => { closeGamePlayer(); state.gameOpen = null; state.moments = null; });
  $("#gameRows").addEventListener("click", ({ target }) => {
    const moment = target.closest("[data-moment]"), cell = target.closest("[data-stat]"), who = target.closest("[data-who]");
    if (moment) return watchGame(moment.dataset.quarter, Number(moment.dataset.moment));
    if (!cell && !who) return;
    const id = cell ? cell.dataset.row : who.dataset.who, key = cell ? cell.dataset.stat : null;
    state.gameOpen = state.gameOpen?.id === id && state.gameOpen.key === key ? null : { id, key };
    renderGameBox(...state.gameBox);
    $$(cell ? "#gameRows [data-stat]" : "#gameRows [data-who]").find((button) => (cell ? button.dataset.row === id && button.dataset.stat === key : button.dataset.who === id))?.focus({ preventScroll: true });
  });
  $("#gameRows").addEventListener("change", async ({ target }) => {
    if (!target.dataset.give) return;
    const who = target.value ? Number(target.value) : null, id = state.jobId;
    target.disabled = true;
    try {
      await api(`/api/jobs/${target.dataset.quarter}/events/${target.dataset.give}`, { method: "PATCH",
        body: JSON.stringify("helper" in target.dataset ? { assisted_by_track: who } : { track_id: who, player_id: null }) });
      toast("선수를 지정했습니다", "ok");
    } catch (err) { toast(err.message, "error"); }
    if (id === state.jobId) await showGameBox(id, state.game.teams);
  });
}

function renderGameBox(box, names) {
  state.gameBox = [box, names];
  const cell = (row, key, id) => {
    const text = statText(row, key), open = state.gameOpen?.id === id && state.gameOpen.key === key;
    return !STAT_EVENTS[key] || !(statValue(row, key) > 0) ? text
      : `<button type="button" class="stat-link${open ? " open" : ""}" data-stat="${key}" data-row="${escapeHtml(id)}" aria-expanded="${open}" title="이 숫자의 장면 보기">${text}</button>`;
  };
  const nobody = (player) => player.jersey_number == null && /^game:\w+-(unassigned|track):/.test(player.player_id);
  const team = (side) => escapeHtml(names[side] || side);
  const cells = (row, id) => STAT_COLUMNS.map(([key]) => `<td${/^[0/-]+$/.test(statText(row, key)) ? ' class="nil"' : ""}>${cell(row, key, id)}</td>`).join("");
  $("#gameRows").innerHTML = teamBlocks(box, {
    name: (side) => names[side] || side,
    player: (player) => `<tr class="team-${player.team}"><td class="name"><span class="name-cell">${player.jersey_number != null ? `<span class="tiny-jersey">#${player.jersey_number}</span>` : ""}${
      player.name === `#${player.jersey_number}` ? "" : `<span class="who">${escapeHtml(rowName(player))}</span>`}${
      nobody(player) ? `<button class="btn ghost small" data-who="${escapeHtml(player.player_id)}" aria-expanded="${state.gameOpen?.id === player.player_id && !state.gameOpen.key}">선수 확인</button>` : ""}</span></td>${
      cells(player, player.player_id)}</tr>${gameOpenRow(player, player.player_id, player.jersey_number != null ? `#${player.jersey_number}` : escapeHtml(rowName(player)))}`,
    total: (side) => `<tr class="total"><td class="name">합계</td>${cells(side, `total:${side.team}`)}</tr>${gameOpenRow(side, `total:${side.team}`, team(side.team))}`,
  });
  const points = (side) => box.teams.find((team) => team.team === side)?.PTS ?? 0;
  $("#gameScore").innerHTML = scoreOf(names, points("home"), points("away"));
  document.dispatchEvent(new CustomEvent("box-shown", { detail: { place: "game", id: state.jobId, order: ["home", "away"], teams: { home: names.home || "home", away: names.away || "away" }, players: box.players } }));
  $("#gameCsv").href = `/api/jobs/${state.jobId}/stats/export.csv`;
}

/* ------------------------------------------------------------- 5. result */
async function loadResult(jobId) {
  try {
    const [result, box, playbook] = await Promise.all([
      api(`/api/jobs/${jobId}/result`),
      api(`/api/jobs/${jobId}/stats`),
      api("/api/playbook"),
    ]);
    if (jobId !== state.jobId) return;
    state.result = result;
    state.box = box;
    state.tracks = result.tracks || [];
    state.events = result.events || [];
    state.plays = result.plays || [];
    state.kinds = null;
    loadKinds();
    state.playbook = playbook;
    state.job = (await api(`/api/jobs/${jobId}`)).job;

    $("#mainTabs").classList.remove("hidden");
    ["#quarterHead", "#quarterTabs"].forEach((selector) => $(selector).classList.remove("hidden"));
    document.body.classList.add("has-result");
    state.quarters = null;
    loadQuarters();
    state.editing = null;
    $("#eventForm").classList.add("hidden");
    renderTeamNames();
    renderStats();
    renderEvents();
    renderPlays();
    renderLibrary();
    renderConfidence();
    setupVideo();
    setupCalibrationRange();
    $("#csvBtn").href = `/api/jobs/${jobId}/stats/export.csv`;
    $("#jsonBtn").href = `/api/jobs/${jobId}/stats/export.json`;
    setTab("review");
    if (state.plays.length) selectPlay(state.plays[0]);
  } catch (err) {
    toast(`결과 로드 실패: ${err.message}`, "error");
  }
}

/* the accuracy notes (js/notes.js): what is left to do, facts, and the engines' own words */
const NOTE_BUTTON = { nobody: "선수 지정", court: "코트 설정", again: "재분석" };
const nobodyOn = (event) => event.type !== "check" && event.type !== "pass" && event.type !== "inbound" && event.type !== "jump_ball"
  && event.track_id == null && !event.player_id && !ofTeam(event);
function renderNotes() {
  const open = state.events.filter(nobodyOn);
  const { act, facts, inner, other } = window.accuracyNotes(state.result, {
    baskets: open.filter(wentIn).length, fouls: open.filter((event) => event.type === "foul").length });
  $("#notesTodo").innerHTML = act.map(({ text, to }) => `<div class="note-todo"><p>${escapeHtml(text)}</p>
    <button class="btn ghost" type="button" data-note="${to}">${NOTE_BUTTON[to]}</button></div>`).join("");
  $("#notesFacts").innerHTML = facts.map(([name, said]) => `<div><dt>${escapeHtml(name)}</dt><dd>${escapeHtml(said)}</dd></div>`).join("")
    + other.map((note) => `<div><dd>${escapeHtml(note)}</dd></div>`).join("");
  const job = state.job || {}, day = job.finished_at ? new Date(job.finished_at).toLocaleString() : "";
  if (!document.body.classList.contains("shared")) inner.unshift([job.title, job.filename, job.source === "youtube" ? "YouTube" : "업로드", job.id, `${job.frame_count || "?"} frames`, `${job.width || "?"}×${job.height || "?"}`, `${job.fps ? job.fps.toFixed(1) : "?"} fps`, day].filter(Boolean).join(" · "));
  $("#notesInner").classList.toggle("hidden", !inner.length);
  $("#notesInnerRows").innerHTML = inner.map((note) => `<li>${escapeHtml(note)}</li>`).join("");
}
function followNote(to) {
  if (to === "again") return $("#reanalyzeDone").scrollIntoView({ block: "center", behavior: "smooth" });
  if (to === "court") {
    if ($("#calibBody").classList.contains("hidden")) $("#calibToggle").click();
    return $("#calibCard").scrollIntoView({ block: "start", behavior: "smooth" });
  }
  state.eventFilter = $("#eventFilter").value = "nobody";
  showTeam("");
  renderEvents();
  $(".pbp-card").scrollIntoView({ block: "center", behavior: "smooth" });
}

/* the head of a quarter: the game's score, a button for each quarter with its own score */
async function loadQuarters() {
  const id = state.jobId, game = state.job?.game_id;
  if (game) {
    try {
      const view = await api(`/api/jobs/${game}/sections`);
      if (id !== state.jobId) return;
      state.quarters = view;
    } catch (_) { /* the quarter's own score is shown */ }
  }
  if (state.box) renderStats();                          // with the head; the teams may change places now
  else renderHead();
  renderEvents();
}
const pointsNow = () => ["home", "away"].map((side) => state.box?.teams?.find((team) => team.team === side)?.PTS ?? 0);
// Whether this quarter has the game's home team as "away": by the names, else by the points; null when neither can tell
function quarterTurned() {
  const view = state.quarters, own = state.result?.team_names || {};
  if (!view) return Boolean(state.job?.turned);         // the shared page says so itself
  if (own.home && own.home === view.teams?.away) return true;
  if (own.home && own.home === view.teams?.home) return false;
  const [home, away] = pointsNow(), saved = view.sections.find((section) => section.job?.id === state.jobId)?.job.points;
  if (!saved || home === away) return null;
  return saved[0] === away && saved[1] === home ? true : saved[0] === home && saved[1] === away ? false : null;
}
// The teams stand in the game's order in every quarter
const teamOrder = () => (quarterTurned() ? ["away", "home"] : ["home", "away"]);
// Points of the quarters before this one, as [home, away] of this quarter; null if one is missing
function pointsBefore() {
  const at = state.quarters?.sections.findIndex((section) => section.job?.id === state.jobId) ?? -1;
  if (at < 0) return state.job?.game_id ? null : [0, 0];
  const turned = quarterTurned(), before = state.quarters.sections.slice(0, at).map((section) => section.job?.points);
  if (at && (turned === null || before.some((points) => !points))) return null;
  const sum = before.reduce((all, points) => [all[0] + points[0], all[1] + points[1]], [0, 0]);
  return turned ? sum.reverse() : sum;
}
function renderHead() {
  const view = state.quarters, turned = quarterTurned(), own = pointsNow();
  const sections = view?.sections || [], known = sections.filter((section) => section.job?.points);
  const pointsOf = (section) => (section.job?.id === state.jobId && turned !== null ? (turned ? [...own].reverse() : own) : section.job?.points);
  const sum = known.map(pointsOf).reduce((all, points) => [all[0] + points[0], all[1] + points[1]], [0, 0]);
  const names = view?.teams?.home ? view.teams : { home: teamName(turned ? "away" : "home"), away: teamName(turned ? "home" : "away") };
  // the shared page has the whole game's score in the row above
  const quarterOnly = !view || document.body.classList.contains("shared");
  const [home, away] = !quarterOnly ? sum : turned ? [...own].reverse() : own;
  const dot = (side) => `<i class="team-dot ${side}"></i>`;
  $("#headScore").innerHTML = `<span>${dot(turned ? "away" : "home")}<span translate="no">${escapeHtml(names.home)}</span></span> <b>${home} : ${away}</b> <span>${dot(turned ? "home" : "away")}<span translate="no">${escapeHtml(names.away || "Away")}</span></span>`
    + (view && known.length < sections.length ? `<small class="muted">${sections.filter((section) => !section.job?.points).map((section) => `${section.quarter}Q`).join(", ")} 미분석</small>` : "");
  $("#quarterNav").innerHTML = sections.map((section) => {
    const points = pointsOf(section), here = section.job?.id === state.jobId;
    return `<button type="button" class="btn ghost" ${section.job ? `data-quarter="${section.job.id}"` : "disabled"} ${here ? 'aria-current="page"' : ""}>
      <span>${section.quarter}Q</span> <span translate="no">${points ? points.join(" : ") : "-"}</span></button>`;
  }).join("");
}

function setupVideo() {
  updateVideoSource();
  const video = $("#video");
  $("#videoEmpty").classList.toggle("hidden", true);
  video.onloadedmetadata = () => {
    const dur = video.duration;
    if (state.plays.length && dur) {
      // plays carry analysis time; the video may start at a trim offset
      state.videoOffset = 0;
    }
  };
}

function updateVideoSource() {
  if (!state.jobId) return;
  const kind = $("#overlayToggle").checked ? "annotated" : "source";
  const video = $("#video");
  const timeS = video.currentTime || 0;
  video.src = `/api/jobs/${state.jobId}/video/${kind}`;
  video.addEventListener("loadedmetadata", () => { video.currentTime = timeS; }, { once: true });
}

const currentVideoTime = () => ($("#video")?.currentTime || 0);

function renderConfidence() {
  const strip = $("#confidenceStrip");
  const series = state.result?.homography?.confidence_series || [];
  if (!series.length) { strip.innerHTML = `<i style="background:var(--line)"></i>`; return; }
  strip.innerHTML = series.map((confidence) => {
    const color = confidence > 0.6 ? "var(--good)" : confidence > 0.3 ? "var(--warn)" : "var(--bad)";
    return `<i style="background:${color}" title="${pct(confidence)}"></i>`;
  }).join("");
}

// [what the column is sorted by and opens, its name, made and tried]
const STAT_COLUMNS = [
  ["seconds_played", "MIN"], ["PTS", "PTS"],
  ["FGA", "FG", "FGM"], ["FG_PCT", "FG%"], ["threePA", "3P", "threePM"], ["THREE_PCT", "3P%"], ["FTA", "FT", "FTM"], ["FREE_PCT", "FT%"],
  ["OREB", "OREB"], ["DREB", "DREB"], ["REB", "REB"], ["AST", "AST"], ["STL", "STL"], ["BLK", "BLK"], ["TO", "TO"], ["PF", "PF"],
  ["plus_minus", "+/-"],
];
const STAT_HELP = {
  FGA: "야투: 성공-시도 (2점슛과 3점슛)", threePA: "3점슛: 성공-시도", FTA: "자유투: 성공-시도",
  plus_minus: "코트에 있는 동안 우리 팀 득점에서 상대 팀 득점을 뺀 값입니다",
};
const statHelp = (key) => (STAT_HELP[key] ? ` title="${STAT_HELP[key]}"` : "");

// Shooting percentages from the counts; null when there was no attempt.
const PCT = {
  FG_PCT: (row) => [row.FGM, row.FGA],
  THREE_PCT: (row) => [row.threePM, row.threePA],
  FREE_PCT: (row) => [row.FTM, row.FTA],
};
const statValue = (row, key) => {
  if (key === "plus_minus") return row[key] ?? null;
  if (!PCT[key]) return row[key] ?? 0;
  const [made, tried] = PCT[key](row);
  return tried ? (100 * made) / tried : null;
};
const statText = (row, key) => {
  const value = statValue(row, key);
  if (key === "plus_minus" && value > 0) return `+${value}`;
  if (key === "seconds_played") return row.seconds_played == null ? "" : !row.seconds_played ? "-" : (value / 60).toFixed(1);
  const made = STAT_COLUMNS.find(([column]) => column === key)?.[2];
  if (made) return `${row[made] ?? 0}/${value}`;
  return value === null ? "-" : PCT[key] ? String(Math.round(value)) : formatStat(value, key);
};
/* One block per team: its name and the column names, the players, the total. The names stay at the left edge. */
function teamBlocks(box, { name, player, total, sorted = "" }) {
  return teamOrder().map((side) => {
    const sum = (box.teams || []).find((team) => team.team === side);
    return `<tr class="team-head"><th class="name" data-key="name"><i class="team-dot ${side}"></i><span>${escapeHtml(name(side))}</span></th>${
      STAT_COLUMNS.map(([key, label]) => `<th data-key="${key}"${statHelp(key)} class="${sorted === key ? "sorted" : ""}">${label}</th>`).join("")}</tr>`
      + box.players.filter((row) => row.team === side).map(player).join("") + (sum ? total(sum) : "");
  }).join("");
}

function renderStats() {
  const box = state.box;
  if (!box) return;
  const rows = [...(box.players || [])];
  rows.sort((oneRow, second) => {
    const key = state.sortKey;
    const byNumber = (oneRow.jersey_number ?? 999) - (second.jersey_number ?? 999);
    if (key === "team") return byNumber * state.sortDir;
    if (key === "name") return String(typedName(trackOf(oneRow) || {})).localeCompare(String(typedName(trackOf(second) || {}))) * state.sortDir || byNumber;
    const left = statValue(oneRow, key), right = statValue(second, key);
    if (left === null || right === null) return (left === null) - (right === null) || byNumber;   // no attempts: always last
    return (left - right) * state.sortDir || byNumber;
  });
  const cells = (row, id) => STAT_COLUMNS.map(([key]) => `<td${/^[0/-]+$/.test(statText(row, key)) ? ' class="nil"' : ""}>${statCell(row, key, id)}</td>`).join("");
  $("#statTable tbody").innerHTML = teamBlocks({ ...box, players: rows }, {
    name: teamName, sorted: state.sortKey,
    player: (player) => `<tr class="team-${player.team}">
      <td class="name"><span class="name-cell">${nameCell(player)}${whoButton(player)}${player.is_captain ? '<span class="cap-badge">©</span>' : ""}</span></td>
      ${cells(player, player.player_id)}</tr>${whoRow(player)}${statRow(player, player.player_id)}`,
    total: (team) => `<tr class="total"><td class="name">합계</td>${cells(team, `total:${team.team}`)}</tr>${statRow(team, `total:${team.team}`)}`,
  });
  bindWho();
  renderHead();
  $("#teamFilter").append(...teamOrder().map((side) => $(`#teamFilter [data-team=${side}]`)));
  renderNotes();
  document.dispatchEvent(new CustomEvent("box-shown", { detail: { place: "quarter", id: state.jobId, order: teamOrder(), teams: { home: teamName("home"), away: teamName("away") }, players: box.players || [] } }));   // js/fives.js
  $("#statTitle").textContent = state.job?.quarter ? `${state.job.quarter}쿼터 박스스코어` : "박스스코어";
  $$("#statTable th").forEach((th) => th.addEventListener("click", () => {
    const key = th.dataset.key;
    // the name column: by shirt number, then by name
    if (key === "name") { state.sortKey = state.sortKey === "team" ? "name" : "team"; state.sortDir = 1; }
    else if (state.sortKey === key) state.sortDir *= -1;
    else { state.sortKey = key; state.sortDir = -1; }
    renderStats();
  }));
}

function formatStat(value, key) {
  if (value == null) return "0";
  if (key.endsWith("_PCT")) return Number(value).toFixed(1);
  return value;
}

const teamName = (side) => state.result?.team_names?.[side] || (side === "home" ? "Home" : "Away");
const OUTCOME = {
  "2PT_MADE": "2점슛 성공", "2PT_MISSED": "2점슛 실패", "3PT_MADE": "3점슛 성공", "3PT_MISSED": "3점슛 실패", FT_MADE: "자유투 성공", FT_MISSED: "자유투 실패",
  TURNOVER: "턴오버", FOUL: "파울", POSSESSION: "슛 없음",
};
const outcomeText = (play) => OUTCOME[play?.outcome] || play?.outcome || "";
const playLabel = (play) => play.play_name || (play.outcome
  ? `${teamName(play.team_in_possession || "home")} ${outcomeText(play)}`
  : play.label || `플레이 ${play.index + 1}`);

function renderTeamNames() {
  for (const side of ["home", "away"]) {
    $$(`[data-team-name=${side}]`).forEach((el) => { el.textContent = teamName(side); });
    const typed = teamName(side), plain = side === "home" ? "Home" : "Away";
    $(`#${side}Name`).value = typed === plain ? "" : typed;
    // the real shirt colour tells which team is which
    const shirt = state.tracks.find((track) => track.team === side && track.color_hex)?.color_hex;
    $(`#${side}Shirt`).innerHTML = `<span class="team-dot ${side}"></span>${plain}`
      + (/^#[0-9a-f]{6}$/i.test(shirt || "") ? `<span class="shirt" style="background:${shirt}" title="유니폼 색"></span>` : "");
  }
}

// "#12" is only the number standing in for a name
const typedName = (track) => (track.name && track.name !== `#${track.jersey_number}` ? track.name : "");

// The track behind a box score row (none for "Unassigned").
const trackOf = (player) => state.tracks.find((track) => player.player_id === `track:${track.track_id}` || (track.player_id && track.player_id === player.player_id));

// Box score name: a text box for players found in the video.
function nameCell(player) {
  const track = trackOf(player);
  const sure = track?.jersey_confidence ? ` title="번호 판독 신뢰도 ${pct(track.jersey_confidence)}"` : "";
  const number = player.jersey_number != null ? `<span class="tiny-jersey"${sure}>#${player.jersey_number}</span>` : "";
  const name = track ? typedName(track) : isTeamRow(player) ? "팀" : "미지정";
  return `${number}${name ? `<span class="who" title="${escapeHtml(name)}">${escapeHtml(name)}</span>` : ""}`;
}

/* Names of both teams and their players, in one window. */
function openNames() {
  renderTeamNames();
  $("#namesForm .team-names").append(...teamOrder().map((side) => $(`#${side}Name`).closest("label")));      // above their own players
  const roster = state.roster?.players || [];
  const box = (track) => `<label class="name-line"><span translate="no" title="번호 판독 신뢰도 ${pct(track.jersey_confidence || 0)}">${track.jersey_number != null ? `#${track.jersey_number}` : `T${track.track_id}`}</span>
      <input type="text" data-name="${track.track_id}" maxlength="60" placeholder="이름 입력" aria-label="선수 이름" value="${escapeHtml(typedName(track))}" ${track.player_id ? "disabled" : ""} />
      ${roster.length ? `<select data-assign="${track.track_id}" aria-label="선수 명단"><option value="">미지정</option>${roster.map((player) =>
        `<option value="${escapeHtml(player.id)}" ${player.id === track.player_id ? "selected" : ""}>${escapeHtml(player.name)}</option>`).join("")}</select>` : ""}</label>`;
  const own = !document.body.classList.contains("shared"), byNumber = (first, second) => (first.jersey_number ?? 999) - (second.jersey_number ?? 999);
  const listed = (side) => (state.box?.players || []).filter((player) => player.team === side).map(trackOf).filter(Boolean);
  // a number seen for a moment can be a wrong reading: the user says whether it was a player
  const maybe = (track) => `<div class="name-maybe"><label><input type="checkbox" data-list="${track.track_id}" /> <span translate="no">#${track.jersey_number}</span></label>
      <span class="hint"><span translate="no">${fmtTime(track.seconds || 0)}</span> <span>동안 보임</span></span>${track.seen?.length ? `<button class="btn ghost small" type="button" data-seen="${track.seen.reduce((best, span) => (span[1] - span[0] > best[1] - best[0] ? span : best))[0]}">장면 보기</button>` : ""}</div>`;
  $("#namesRows").innerHTML = teamOrder().map((side) => {
    const inBox = listed(side), others = own ? state.tracks.filter((track) => track.team === side && track.jersey_number != null && !inBox.includes(track)) : [];
    return `<div data-side="${side}"><h3><i class="team-dot ${side}"></i><span translate="no">${escapeHtml(teamName(side))}</span></h3>${[...inBox].sort(byNumber).map(box).join("")}${
      own ? `<div class="names-new"></div><button class="btn ghost small" type="button" data-add-player="${side}">선수 추가</button>` : ""}${
      others.length ? `<p class="hint">번호가 잠깐 보인 선수입니다. 뛰었다면 선택하세요.</p>${others.sort(byNumber).map(maybe).join("")}` : ""}</div>`;
  }).join("");
  $("#namesSheet").showModal();
  state.namesDone = false;
  state.namesWere = namesTyped();
}
const namesTyped = () => JSON.stringify([...$("#namesForm").elements].map((field) => (field.type === "checkbox" ? field.checked : field.value)));
function namesClick({ target }) {
  const { addPlayer, seen } = target.dataset;
  if (seen) { $("#namesSheet").close(); setTab("review"); seekTo(Number(seen)); }
  if (!addPlayer) return;
  const line = document.createElement("div");
  line.className = "name-line is-new";
  line.innerHTML = `<input type="text" inputmode="numeric" maxlength="2" data-new-number placeholder="번호" aria-label="등번호" /><input type="text" maxlength="60" data-new-name placeholder="이름 입력" aria-label="선수 이름" />`;
  target.closest("[data-side]").querySelector(".names-new").append(line);
  line.firstElementChild.focus();
}
const namesChanged = () => namesTyped() !== state.namesWere;
async function saveNames(event) {
  event?.preventDefault();
  const button = $("#namesForm [type=submit]"), id = state.jobId;
  button.disabled = true;
  try {
    const fresh = $$("#namesRows .is-new").map((line) => ({
      team: line.closest("[data-side]").dataset.side, number: line.querySelector("[data-new-number]").value.trim(), name: line.querySelector("[data-new-name]").value.trim(),
    })).filter((each) => each.number || each.name);
    if (fresh.some((each) => !/^\d{1,2}$/.test(each.number))) throw new Error("등번호를 0에서 99 사이로 입력하세요");
    const teams = Object.fromEntries(["home", "away"].map((side) => [side, $(`#${side}Name`).value.trim()]));
    const shown = (side) => (teamName(side) === (side === "home" ? "Home" : "Away") ? "" : teamName(side));
    if (!document.body.classList.contains("shared") && (teams.home !== shown("home") || teams.away !== shown("away"))) {
      await api(`/api/jobs/${id}/teams`, { method: "PATCH", body: JSON.stringify(teams) });
    }
    for (const field of $$("#namesRows [data-name], #namesRows [data-assign]")) {
      const trackId = field.dataset.name || field.dataset.assign, track = state.tracks.find((each) => String(each.track_id) === trackId);
      const before = field.dataset.name ? typedName(track) : track.player_id || "", now = field.value.trim();
      if (!field.disabled && now !== before) await api(`/api/jobs/${id}/tracks/${trackId}`, { method: "PATCH", body: JSON.stringify(field.dataset.name ? { name: now } : { player_id: now || null }) });
    }
    for (const field of $$("#namesRows [data-list]:checked")) await api(`/api/jobs/${id}/tracks/${field.dataset.list}`, { method: "PATCH", body: JSON.stringify({ listed: true }) });
    for (const each of fresh) await api(`/api/jobs/${id}/tracks`, { method: "POST", body: JSON.stringify({ team: each.team, jersey_number: Number(each.number), name: each.name }) });
    state.namesDone = true;
    $("#namesSheet").close();
    toast("이름을 저장했습니다", "ok");
    if (id === state.jobId) { await refreshResult(); renderTeamNames(); await loadQuarters(); }
  } catch (err) {
    toast(`저장하지 못했습니다: ${err.message}`, "error");
    if (id === state.jobId && !$("#namesSheet").open) $("#namesSheet").showModal();      // what was typed is still in it
  }
  button.disabled = false;
}

/* A row without a known player: every moment behind it, to watch and to name. */
const isTeamRow = (player) => String(player.player_id).startsWith("team:");
const unknownRow = (player) => !isTeamRow(player) && player.jersey_number == null && !typedName(trackOf(player) || {}) && !trackOf(player)?.player_id;
const momentsOf = (player) => {
  const id = trackOf(player)?.track_id ?? null;
  return state.events.filter((event) => event.type !== "check" && event.type !== "pass" && event.type !== "inbound" && event.type !== "jump_ball" && !event.player_id && !ofTeam(event)
    && (event.track_id ?? null) === id && (id !== null || (event.team || "home") === player.team));
};

function whoButton(player) {
  if (!unknownRow(player)) return "";
  const open = state.whoOpen === player.player_id;
  return `<button class="btn ghost small" data-who="${escapeHtml(player.player_id)}" aria-expanded="${open}">선수 확인</button>`;
}

function whoRow(player) {
  if (!unknownRow(player) || state.whoOpen !== player.player_id) return "";
  const team = state.tracks.filter((track) => track.team === player.team && (track.jersey_number != null || typedName(track)))
    .sort((first, second) => (first.jersey_number ?? 999) - (second.jersey_number ?? 999));
  const pick = team.map((track) => `<option value="${track.track_id}">${escapeHtml([track.jersey_number != null ? `#${track.jersey_number}` : "", typedName(track)].filter(Boolean).join(" "))}</option>`).join("");
  const events = momentsOf(player).map((event) => `<li>
      <button class="btn ghost small" data-watch="${event.t}">▶ ${fmtMoment(event.t)}</button>
      <span class="event-type ${eventTone(event.type)}">${eventLabel(event)}</span>
      <select data-give="${event.id}" aria-label="선수 선택"><option value="">선수 선택</option>${pick}</select></li>`).join("");
  const seen = (trackOf(player)?.seen || []).filter(([start, end]) => end - start >= 1)
    .map(([start, end]) => `<button class="btn ghost small" data-watch="${start}" data-lead="0">${fmtMoment(start)}–${fmtMoment(end)}</button>`).join("");
  return `<tr class="who-row"><td colspan="${STAT_COLUMNS.length + 1}">
    <p class="hint">시간을 누르면 영상이 그 순간 조금 전부터 재생됩니다. 누구인지 알면 선수를 선택하세요.</p>
    <ul class="who-list">${events || `<li class="hint">이 줄에 남은 플레이가 없습니다.</li>`}</ul>
    ${seen ? `<p class="hint">번호를 읽지 못한 선수가 화면에 나온 시간 (여러 선수일 수 있습니다)</p><div class="who-seen">${seen}</div>` : ""}
  </td></tr>`;
}

/* A number in the box score opens the moments it counts. The rules are those of
   build_box_score on the server: the list is as long as the number (points: its baskets). */
const shotKind = (event) => event.shot_type || (event.type.startsWith("free_throw") ? "ft" : "2pt");
const isShot = (event) => /^(shot|free_throw)_(made|missed)$/.test(event.type);
const wentIn = (event) => isShot(event) && (event.made ?? event.type.endsWith("made"));
const STAT_EVENTS = {
  PTS: wentIn,
  FGM: (event) => wentIn(event) && shotKind(event) !== "ft", FGA: (event) => isShot(event) && shotKind(event) !== "ft",
  twoPM: (event) => wentIn(event) && !["ft", "3pt"].includes(shotKind(event)), twoPA: (event) => isShot(event) && !["ft", "3pt"].includes(shotKind(event)),
  threePM: (event) => wentIn(event) && shotKind(event) === "3pt", threePA: (event) => isShot(event) && shotKind(event) === "3pt",
  FTM: (event) => wentIn(event) && shotKind(event) === "ft", FTA: (event) => isShot(event) && shotKind(event) === "ft",
  REB: (event) => event.type === "rebound", OREB: (event) => event.type === "rebound" && event.rebound_type === "offensive",
  DREB: (event) => event.type === "rebound" && event.rebound_type !== "offensive",
  AST: (event) => event.type === "assist" || (wentIn(event) && shotKind(event) !== "ft" && event.assisted_by_track != null),
  STL: (event) => event.type === "steal", BLK: (event) => event.type === "block", TO: (event) => event.type === "turnover", PF: (event) => event.type === "foul",
};
const helped = (event, key) => key === "AST" && event.type !== "assist";          // the helper sits on the basket
const doer = (event, key) => (helped(event, key) ? event.assisted_by_track : event.track_id) ?? null;

function statMoments(row, key, id) {
  const total = id.startsWith("total:");
  return state.events.filter(STAT_EVENTS[key]).filter((event) => {
    const who = doer(event, key), doerTrack = who === null ? null : state.tracks.find((track) => track.track_id === who);
    if (total) return (event.team || doerTrack?.team || "home") === row.team;
    if (who === null) return id === `${ofTeam(event) ? "team" : "unassigned"}:${event.team || "home"}`;
    return id === `track:${who}` || (!!doerTrack?.player_id && doerTrack.player_id === id);
  });
}

function statCell(row, key, id) {
  const text = statText(row, key);
  if (!STAT_EVENTS[key] || !(statValue(row, key) > 0)) return text;
  const open = state.statOpen?.id === id && state.statOpen.key === key;
  return `<button type="button" class="stat-link${open ? " open" : ""}" data-stat="${key}" data-row="${escapeHtml(id)}"
    aria-expanded="${open}" title="이 숫자의 장면 보기">${text}</button>`;
}

const teamOptions = (team, chosen, tracks = state.tracks) => tracks
  .filter((track) => track.team === team && (track.jersey_number != null || typedName(track) || track.track_id === chosen))
  .sort((first, second) => (first.jersey_number ?? 999) - (second.jersey_number ?? 999))
  .map((track) => `<option value="${track.track_id}" ${track.track_id === chosen ? "selected" : ""}>${escapeHtml(
    [track.jersey_number != null ? `#${track.jersey_number}` : `T${track.track_id}`, typedName(track)].filter(Boolean).join(" "))}</option>`).join("");

function statRow(row, id) {
  if (state.statOpen?.id !== id) return "";
  const { key } = state.statOpen;
  const label = STAT_COLUMNS.find(([column]) => column === key)[1];
  const list = statMoments(row, key, id).map((event) => `<li>
      <button class="btn ghost small" data-watch="${event.t}">▶ ${fmtMoment(event.t)}</button>
      <span class="event-type ${eventTone(event.type)}">${eventLabel(event)}</span>
      <span class="muted">${isShot(event) && shotKind(event) !== "ft" ? shotKind(event) : ""}${helped(event, key) ? ` ${escapeHtml(eventPlayer(event))}` : ""}</span>
      <select data-give="${event.id}" ${helped(event, key) ? "data-helper" : ""} aria-label="선수 선택"><option value="">${helped(event, key) ? "어시스트 없음" : "미지정"}</option>${teamOptions(event.team || row.team, doer(event, key))}</select>
      <button class="btn ghost small" data-fix="${event.id}">수정</button></li>`).join("");
  const name = id.startsWith("total:") ? teamName(row.team) : row.jersey_number != null ? `#${row.jersey_number}` : typedName(trackOf(row) || {}) || (isTeamRow(row) ? "팀" : "미지정");
  return `<tr class="who-row"><td colspan="${STAT_COLUMNS.length + 1}">
    <p class="stat-head"><b>${escapeHtml(name)}</b> <b>${label}</b></p>
    <p class="hint">시간을 누르면 영상이 그 순간 조금 전부터 재생됩니다. 선수가 틀렸으면 여기서 바꾸세요.</p>
    <ul class="who-list">${list || `<li class="hint">이 줄에 남은 플레이가 없습니다.</li>`}</ul></td></tr>`;
}

/* A moment the analysis left open: counted only once somebody has said what it was. */
const ANSWER_LABEL = { shot: "슛 실패", pass: "패스", turnover: "턴오버", block: "블록슛", in_time: "버저 전에 던짐", late: "버저 후에 던짐", violation: "위반", no_violation: "위반 아님", nothing: "해당 없음" };
const answerLabel = ({ answer, events }) => (answer.startsWith("player_") ? eventPlayer(events[0]) : answer.startsWith("out_") ? `아웃, ${teamName(events[0].team)} 볼` : ANSWER_LABEL[answer] || teamName(answer));
const QUESTION = { rebound: "슛이 빗나갔습니다. 리바운드는 누가 잡았나요?", board: "득점 장면을 확인하지 못해 어느 팀의 득점인지 알 수 없습니다. 점수판 왼쪽은 어느 팀인가요?", shot: "공이 골대 근처를 지나갔습니다. 슛이었나요?", block: "슛이 블록된 건가요, 공을 빼앗긴 건가요?", blocked: "이 슛은 블록된 건가요?", in_time: "쿼터 종료 버저가 울리기 전에 던진 슛인가요?", shot_clock: "샷클락이 0이 됐습니다. 샷클락 위반이었나요?", eight_seconds: "8초 안에 공이 센터 라인을 넘지 못한 것 같습니다. 8초 위반이었나요?" };
function questionRow(question) {
  const means = (option) => option.events.map((event) => `${eventPlayer(event) || "?"} ${EVENT_LABEL[event.type]}`).join(" → ");
  if (question.question === "kept") return keptRow(question);
  return `<div class="event-row ask" data-t="${question.t}" data-type="check" data-id="${question.id}">
      <span class="t">${fmtMoment(question.t)}</span>
      <div><span class="event-type check">확인 필요</span>${question.team ? ` · ${escapeHtml(teamName(question.team))}` : ""}
        <p>${QUESTION[question.question] || ""}</p>
        <div class="ask-row">${question.team ? `<select data-asked aria-label="선수 선택"><option value="">미지정</option>${teamOptions(question.team, question.track_id)}</select>` : ""}
        ${(question.options || []).map((option) => `<button class="btn ghost small" data-answer="${option.answer}" title="${escapeHtml(means(option))}">${escapeHtml(answerLabel(option))}</button>`).join("")}</div></div>
    </div>`;
}

/* A correction that a new analysis left without a clear place (backend/corrections.py). */
const keptOther = (play) => [fmtMoment(play.t), play.team && teamName(play.team), eventPlayer(play), eventLabel({ type: play.type })].filter(Boolean).join(" ");
/* What the new analysis has there instead: the plays the buttons speak of, or others of that kind. */
const SAME_PLAY_S = 2.5;         // as NEAR_S in corrections.py
function keptInstead({ was, t, options }) {
  const named = options.flatMap((option) => option.about || []);
  const kind = (type) => (/^shot_/.test(type) ? "shot" : type);
  return named.length ? named : (state.result?.events || []).filter((play) => play.source !== "manual" && kind(play.type) === kind(was.type) && Math.abs(play.t - t) <= SAME_PLAY_S);
}
function keptLabel(question, option) {
  const { was } = question, instead = keptInstead(question).length;
  const other = ({ about: [play] }) => keptOther(play);
  return option.answer === "new" ? (instead ? "새 분석 결과 유지" : "내 수정 삭제") : option.answer === "mine" ? (instead ? "둘 다 유지" : "내 수정 유지")
    : `${was.removed ? "이 플레이 삭제" : "이 플레이를 내 수정으로 바꾸기"}: ${other(option)}`;
}
const optionLabel = (question, option) => (question.question === "kept" ? keptLabel(question, option) : answerLabel(option));
const keptNew = (question) => { const plays = keptInstead(question); return plays.length ? plays.map(keptOther) : ["이 순간에 해당 플레이 없음"]; };
const questionText = ({ question, was, t, options }) => (question !== "kept" ? [QUESTION[question] || ""]
  : ["새 분석 결과가 내 수정과 다릅니다. 어느 쪽이 맞나요?", "내 수정", EVENT_LABEL[was.type] || "", was.number != null ? `#${was.number}` : "", was.removed ? "삭제함" : "", "새 분석", ...keptNew({ question, was, t, options })]).filter(Boolean);

function keptRow(question) {
  const { was, options } = question;
  const who = (number) => (number != null ? ` #${number}` : "");
  const label = (option) => keptLabel(question, option);
  return `<div class="event-row ask" data-t="${question.t}" data-type="check" data-id="${question.id}">
      <span class="t">${fmtMoment(question.t)}</span>
      <div><span class="event-type check">확인 필요</span>${question.team ? ` · ${escapeHtml(teamName(question.team))}` : ""}
        <p>새 분석 결과가 내 수정과 다릅니다. 어느 쪽이 맞나요?</p>
        <p><span>내 수정</span>: <b><span>${EVENT_LABEL[was.type] || ""}</span>${who(was.number)}</b>${was.removed ? ` <span>삭제함</span>` : ""}</p>
        <p><span>새 분석</span>: <b>${keptNew(question).map((part) => `<span>${escapeHtml(part)}</span>`).join(", ")}</b></p>
        <div class="ask-row">${question.team && !was.removed ? `<select data-asked aria-label="선수 선택"><option value="">미지정</option>${teamOptions(question.team, question.track_id)}</select>` : ""}
        ${options.map((option) => `<button class="btn ghost small" data-answer="${option.answer}">${escapeHtml(label(option))}</button>`).join("")}</div></div>
    </div>`;
}

function bindQuestions() {
  $$("#eventList .ask-row").forEach((box) => {
    box.addEventListener("click", (ev) => ev.stopPropagation());          // choosing is not "play the video"
    const buttons = [...box.querySelectorAll("[data-answer]")];
    buttons.forEach((button) => button.addEventListener("click", async () => {
      const who = box.querySelector("[data-asked]")?.value;
      buttons.forEach((other) => { other.disabled = true; });
      try {
        await api(`/api/jobs/${state.jobId}/events/${box.closest(".event-row").dataset.id}/answer`,
          { method: "POST", body: JSON.stringify({ answer: button.dataset.answer, track_id: who ? Number(who) : null }) });
        toast("답을 저장했습니다", "ok");
        await refreshResult();
      } catch (err) { toast(err.message, "error"); buttons.forEach((other) => { other.disabled = false; }); }
    }));
  });
}

function bindWho() {
  $$("#statTable [data-stat]").forEach((button) => button.addEventListener("click", () => {
    const { row: id, stat: key } = button.dataset;
    state.statOpen = state.statOpen?.id === id && state.statOpen.key === key ? null : { id, key };
    state.whoOpen = null;
    renderStats();
    $$("#statTable [data-stat]").find((cell) => cell.dataset.row === id && cell.dataset.stat === key)?.focus({ preventScroll: true });
  }));
  $$("#statTable [data-fix]").forEach((button) => button.addEventListener("click", () => editEvent(button.dataset.fix)));
  $$("#statTable [data-who]").forEach((button) => button.addEventListener("click", () => {
    state.whoOpen = state.whoOpen === button.dataset.who ? null : button.dataset.who;
    state.statOpen = null;
    renderStats();
  }));
  $$("#statTable [data-watch]").forEach((button) => button.addEventListener("click", () => {
    seekTo(Number(button.dataset.watch), Number(button.dataset.lead ?? REWIND_S));
    $("#video").scrollIntoView({ block: "center", behavior: "smooth" });
  }));
  $$("#statTable [data-give]").forEach((sel) => sel.addEventListener("change", async () => {
    const inStat = !!state.statOpen, who = sel.value ? Number(sel.value) : null;
    if (who === null && !inStat) return;
    try {
      await api(`/api/jobs/${state.jobId}/events/${sel.dataset.give}`, { method: "PATCH",
        body: JSON.stringify("helper" in sel.dataset ? { assisted_by_track: who } : inStat ? { track_id: who, player_id: null } : { track_id: who }) });
      toast("선수를 지정했습니다", "ok");
      await refreshResult();
    } catch (err) { toast(err.message, "error"); }
  }));
}

// a rebound of the team and of no player (FIBA), not one still to be named
const ofTeam = (event) => ["rebound", "turnover"].includes(event.type) && event.detail === `team ${event.type}` && event.track_id == null && !event.player_id;
const eventLabel = (event) => (ofTeam(event) ? { rebound: "팀 리바운드", turnover: "팀 턴오버" }[event.type] : EVENT_LABEL[event.type] || event.type);
const EVENT_LABEL = {
  shot_made: "슛 성공", shot_missed: "슛 실패", free_throw_made: "자유투 성공",
  free_throw_missed: "자유투 실패", rebound: "리바운드", assist: "어시스트",
  steal: "스틸", block: "블록슛", turnover: "턴오버", foul: "파울", pass: "패스",
  inbound: "드로인", jump_ball: "점프볼",
  substitution: "교체", period_start: "쿼터 시작", period_end: "쿼터 종료",
  score_adjustment: "점수 조정", check: "확인 필요",
};

/* Plays changed by an answer: drawn at once, without loading the whole result again. */
let statsAsked = 0;
async function playsChanged(gone, come) {
  const id = state.jobId, mine = ++statsAsked;
  state.events = [...state.events.filter((event) => !gone.includes(event.id)), ...come].sort((one, two) => one.t - two.t);
  state.result.events = state.events;
  renderEvents();
  const box = await api(`/api/jobs/${id}/stats`);
  if (id !== state.jobId || mine !== statsAsked) return;       // a later answer is on its way
  state.box = box;
  renderStats();
  renderEvents();
}
// for the shared page's list of corrections and for doubts.js
window.courtWords = { JERSEYS, EVENT_LABEL, QUESTION, fmtTime, state, api, toast, escapeHtml, fmtMoment, openOnHover, eventTone, eventLabel, answerLabel, teamName, teamOptions, typedName,
  seekTo, watchGame, closeGamePlayer, quarterName, editEvent, addEvent: (from) => openEventForm(null, from), refreshResult, playsChanged, openJob, goHome, optionLabel, questionText, offset: () => Number(state.job?.trim_start_s) || 0 };

/* An info circle. A real mouse only: a tap would leave :hover stuck on. */
function openOnHover(circle) {
  circle.addEventListener("pointerenter", (event) => circle.classList.toggle("hovered", event.pointerType === "mouse"));
  circle.addEventListener("pointerleave", () => circle.classList.remove("hovered"));
}

function eventTone(type) {
  if (type.endsWith("made")) return "make";
  if (type.endsWith("missed")) return "miss";
  return "neutral";
}

const eventPlayer = (event) => {               // the shirt number; the name only if there is none
  const track = state.tracks.find((candidate) => candidate.track_id === event.track_id);
  return track?.jersey_number != null ? `#${track.jersey_number}` : event.player_name || track?.name || "";
};

const basketFromPlay = (event) => event.type === "shot_made" && event.shot_type !== "ft";
const helperText = (event) => {
  if (!basketFromPlay(event) || event.assisted_by_track == null) return "";
  const who = eventPlayer({ track_id: event.assisted_by_track });
  return who ? `<span class="helper"> · <span>어시스트</span> ${escapeHtml(who)}</span>` : "";
};

// Who passed to this player right before a basket, from the passes that were seen.
function passerBefore(timeS, team, scorer) {
  if (scorer == null) return null;
  const before = state.events.filter((event) => event.t < timeS - 0.05 && timeS - event.t <= 5 && event.team === team && event.track_id != null
    && event.type === "pass" && event.detail === `to track ${scorer}` && event.track_id !== scorer).pop();
  // a shot, a rebound or a lost ball in between: the pass did not lead to this basket
  const broken = before && state.events.some((event) => event.t > before.t && event.t < timeS - 0.3
    && /^(shot|free_throw|rebound|turnover|steal|block)/.test(event.type) && event.id !== state.editing?.id);
  return before && !broken ? before.track_id : null;
}

// Light up what is happening in the video right now and keep it in view.
// A shot's time is when the ball reaches the rim, so it starts a bit earlier.
function followVideo(jump = false) {
  const list = $("#eventList");
  const offset = $("#overlayToggle").checked ? 0 : Number(state.job?.trim_start_s) || 0;
  const now = currentVideoTime() - offset;
  const rows = $$("#eventList .event-row");
  let fresh = null;
  rows.forEach((row) => {
    const timeS = Number(row.dataset.t);
    const lead = /^(shot|free_throw)/.test(row.dataset.type) ? 1.5 : 0.5;
    const on = now >= timeS - lead && now <= timeS + 1.5;
    if (on && !row.classList.contains("now")) fresh = fresh || row;
    row.classList.toggle("now", on);
  });
  // don't pull the list away from someone who is reading or editing it
  const target = fresh || (jump && rows.find((row) => row.classList.contains("now")));
  if (target && (jump || !list.matches(":hover"))) {
    const top = target.offsetTop - list.offsetTop - (list.clientHeight - target.offsetHeight) / 2;
    list.scrollTo({ top, behavior: jump ? "auto" : "smooth" });
  }
}

// "2점슛 성공", "공격 리바운드": the kind of a play in full
function playKind(event) {
  if (isShot(event)) {
    const made = wentIn(event), kind = shotKind(event);
    if (kind === "ft") return made ? "자유투 성공" : "자유투 실패";
    if (kind === "3pt") return made ? "3점슛 성공" : "3점슛 실패";
    return made ? "2점슛 성공" : "2점슛 실패";
  }
  if (event.type === "rebound" && !ofTeam(event)) return event.rebound_type === "offensive" ? "공격 리바운드" : "수비 리바운드";
  if (event.type === "pass" && event.handoff) return "핸드오프";
  return eventLabel(event);
}
// The score after each basket: of the game, or of this quarter when an earlier one is missing
function runningScore() {
  const [home, away] = pointsBefore() || [0, 0], now = { home, away }, after = new Map();
  for (const event of [...state.events].sort((first, second) => first.t - second.t)) {
    if (!wentIn(event) || !now.hasOwnProperty(event.team)) continue;
    now[event.team] += { ft: 1, "3pt": 3 }[shotKind(event)] || 2;
    after.set(event.id, teamOrder().map((side) => now[side]));
  }
  return after;
}

function showTeam(team) {
  state.teamFilter = team;
  $$("#teamFilter .seg").forEach((button) => {
    button.classList.toggle("active", button.dataset.team === team);
    button.setAttribute("aria-pressed", button.dataset.team === team);
  });
}

const REWIND_S = 3;                                 // a click on an event starts this long before it

// a row in full, for the pointer: a long one is cut off in the list
function wholeLine(event) {
  const plain = document.createElement("i");
  plain.innerHTML = `${playKind(event)}${helperText(event)}`;
  return [fmtMoment(event.t), event.team && teamName(event.team), eventPlayer(event), plain.textContent].filter(Boolean).join(" ");
}

try { if (localStorage.getItem("cv-team-as") === "color") state.teamAs = "color"; } catch (_) { /* private window */ }
function showTeamAs(way) {
  state.teamAs = way;
  try { localStorage.setItem("cv-team-as", way); } catch (_) { /* this visit only */ }
  $$("#teamAs [data-as]").forEach((button) => {
    button.classList.toggle("active", button.dataset.as === way);
    button.setAttribute("aria-pressed", button.dataset.as === way);
  });
}
showTeamAs(state.teamAs || "name");
$("#teamAs").addEventListener("click", ({ target }) => {
  if (!target.dataset.as) return;
  showTeamAs(target.dataset.as);
  renderEvents();
});

/* Who came in for whom, from the same fives as in the table of lineups (fives.js): not plays of
   their own, so there is nothing to edit here. */
function substitutions(rows) {
  return ["home", "away"].flatMap((team) => {
    const stints = rows.filter((row) => row.team === team)
      .flatMap(({ numbers, stints = [] }) => stints.map(({ start }) => ({ start, numbers }))).sort((one, two) => one.start - two.start);
    return stints.slice(1).map(({ start, numbers }, index) => {
      const before = stints[index].numbers, not = (some) => (number) => !some.includes(number);
      return { type: "substitution", t: start, team, came: numbers.filter(not(before)), left: before.filter(not(numbers)) };
    }).filter(({ came }) => came.length);
  });
}
document.addEventListener("fives-known", ({ detail: { id, rows } }) => {
  if (id !== state.jobId) return;
  state.subs = { id, list: substitutions(rows) };
  renderEvents();
});
const shirtsOf = (numbers) => numbers.map((number) => `#${number}`).join(" ");
const subRow = ({ t, team, came, left }) => `
    <div class="event-row sub" data-t="${t}" data-type="substitution" title="영상에 보인 선수들로 추정한 교체 시각입니다">
      <span class="t">${fmtMoment(t)}</span>
      <span class="what">${state.teamAs === "color" ? `<i class="team-dot ${team}"></i>` : `<span class="row-team" translate="no">${escapeHtml(teamName(team))}</span> `}<span class="event-type">선수 교체</span> <span translate="no">IN ${shirtsOf(came)} · OUT ${shirtsOf(left)}</span></span>
    </div>`;

function renderEvents() {
  const list = $("#eventList");
  const filter = state.eventFilter;
  const subs = state.subs?.id === state.jobId && (!filter || filter === "substitution") ? state.subs.list : [];
  const events = [...subs, ...state.events].sort((one, two) => one.t - two.t)     // at one moment the substitution comes first
    .filter((event) => !filter || (filter === "nobody" ? nobodyOn(event) : event.type === filter))
    .filter((event) => !state.teamFilter || event.team === state.teamFilter)
    .filter((event) => event.type !== "pass" || filter === "pass");
  if (!events.length && state.events.length && (filter || state.teamFilter)) {
    list.innerHTML = `<p class="hint">고른 조건에 맞는 플레이가 없습니다.</p>`;
    return;
  }
  if (!events.length) {
    list.innerHTML = `<p class="hint">플레이가 없습니다. 빠진 플레이가 있으면 “플레이 추가”를 누르세요.</p>`;
    return;
  }
  const score = runningScore();
  list.innerHTML = events.map((event) => (event.type === "check" ? questionRow(event) : event.type === "substitution" ? subRow(event) : `
    <div class="event-row ${wentIn(event) ? "basket" : event.type === "inbound" || event.type === "pass" ? "quiet" : ""}" data-t="${event.t}" data-type="${event.type}" data-id="${event.id}" title="${escapeHtml(wholeLine(event))}">
      <span class="t">${fmtMoment(event.t)}</span>
      <span class="what">${!event.team ? "" : state.teamAs === "color" ? `<i class="team-dot ${event.team}"></i>` : `<span class="row-team" translate="no">${escapeHtml(teamName(event.team))}</span> `}<b>${escapeHtml(eventPlayer(event))}</b>
        <span class="event-type">${playKind(event)}</span>${helperText(event)}${event.review ? ` <span class="unreviewed">검토 전</span>` : ""}</span>
      ${score.has(event.id) ? `<span class="sum" translate="no">${score.get(event.id).join(" : ")}</span>` : ""}
      <span class="event-actions">
        <button class="icon-btn" data-edit="${event.id}">수정</button>
        <button class="icon-btn" data-del="${event.id}">삭제</button>
      </span>
    </div>`)).join("");
  bindQuestions();
  document.dispatchEvent(new CustomEvent("events-shown"));

  followVideo(true);
  $$(".event-row").forEach((row) => row.addEventListener("click", (ev) => {
    if (ev.target.dataset.edit || ev.target.dataset.del) return;
    $$("#eventList .picked").forEach((other) => other.classList.toggle("picked", other === row));
    row.classList.add("picked");                    // its buttons show, also without a mouse
    seekTo(Number(row.dataset.t), REWIND_S);        // see it happen, not what came after
  }));
  $$("#eventList [data-edit]").forEach((btn) => btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    editEvent(btn.dataset.edit);
  }));
  $$("#eventList [data-del]").forEach((btn) => btn.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    if (!confirm("이 플레이를 삭제할까요?")) return;
    try {
      await api(`/api/jobs/${state.jobId}/events/${btn.dataset.del}`, { method: "DELETE" });
      await refreshResult();
    } catch (err) { toast(err.message, "error"); }
  }));
}

// Players of the chosen team: those found in the video, then any roster entry.
function fillEventPlayers(chosen = "") {
  const team = $("#evTeam").value;
  const found = state.tracks.filter((track) => track.team === team)
    .sort((first, second) => (first.jersey_number ?? 999) - (second.jersey_number ?? 999))
    .map((track) => {
      const number = track.jersey_number != null ? `#${track.jersey_number}` : `T${track.track_id}`;
      return [`t${track.track_id}`, typedName(track) ? `${number} ${typedName(track)}` : number];
    });
  const mapped = new Set(state.tracks.map((track) => track.player_id).filter(Boolean));
  const roster = (state.roster?.players || []).filter((player) => !mapped.has(player.id))
    .map((player) => [`p${player.id}`, `${player.name}${player.jersey_number ? ` (#${player.jersey_number})` : ""}`]);
  $("#evPlayer").innerHTML = `<option value="">미지정</option>`
    + [...found, ...roster].map(([choice, label]) => `<option value="${escapeHtml(choice)}">${escapeHtml(label)}</option>`).join("");
  $("#evPlayer").value = chosen;
  if ($("#evPlayer").selectedIndex < 0) $("#evPlayer").value = "";
}

// The passer of a basket: kept, or looked up again once somebody else is the scorer.
function fillHelper(keep = null) {
  const opt = $("#evType").selectedOptions[0], team = $("#evTeam").value, who = $("#evPlayer").value;
  const basket = opt?.value === "shot_made";
  $("#evHelperField").classList.toggle("hidden", !basket);
  const scorer = who[0] === "t" ? Number(who.slice(1)) : null;
  const typed = parseTimeToSec($("#evT").value), time = window.courtClock ? window.courtClock.read(typed) ?? NaN : typed;
  const chosen = !basket ? null : keep ?? passerBefore(state.editing && $("#evT").value.trim() === momentClock(state.editing.t) ? state.editing.t : time, team, scorer);
  $("#evHelper").innerHTML = `<option value="">어시스트 없음</option>${teamOptions(team, chosen)}`;
  $("#evHelper").querySelector(`option[value="${scorer}"]`)?.remove();
  $("#evHelper").value = chosen == null || chosen === scorer ? "" : String(chosen);
}

// One form for a new event and for changing an old one. `from`: the time, team and player a new one starts with.
function openEventForm(event = null, from = null) {
  state.editing = event;
  const offset = $("#overlayToggle").checked ? 0 : Number(state.job?.trim_start_s) || 0;
  $("#evT").value = momentClock(event ? event.t : from ? from.t : currentVideoTime() - offset);
  if (from?.team) $("#evTeam").value = from.team;
  if (from) $("#evType").value = from.question === "rebound" ? "rebound" : "shot_missed";      // never a basket by accident
  if (event) {
    // older analyses keep a free throw as a shot of the kind "ft"
    const type = event.shot_type === "ft" ? event.type.replace("shot_", "free_throw_") : event.type;
    const same = $$("#evType option").filter((option) => option.value === type);
    const pick = same.find((option) => (option.dataset.shot || "2pt") === (event.shot_type || "2pt")) || same[0];
    if (pick) pick.selected = true;
    if (ofTeam(event)) same.find((option) => "ofTeam" in option.dataset).selected = true;
    $("#evTeam").value = event.team || "home";
  }
  fillEventPlayers(!event ? (from?.track_id != null ? `t${from.track_id}` : "") : event.track_id != null ? `t${event.track_id}` : event.player_id ? `p${event.player_id}` : "");
  const sure = event && basketFromPlay(event) && (event.assisted_by_track != null || event.track_id != null);
  fillHelper(sure ? event.assisted_by_track ?? "" : null);
  $("#eventForm").classList.remove("hidden");
  $("#eventForm").scrollIntoView({ block: matchMedia("(max-width: 768px)").matches ? "start" : "nearest" });
}

function editEvent(eventId) {
  const event = state.events.find((event) => event.id === eventId);
  if (event) openEventForm(event);
}

async function submitEvent(ev) {
  ev.preventDefault();
  const old = state.editing;
  const opt = $("#evType").selectedOptions[0];
  const whole = "ofTeam" in opt.dataset, type = opt.value, who = whole ? "" : $("#evPlayer").value, team = $("#evTeam").value;
  const timeS = readMoment($("#evT").value);
  if (timeS === null) return;
  const body = {
    type, team,
    track_id: who[0] === "t" ? Number(who.slice(1)) : null,
    player_id: who[0] === "p" ? who.slice(1) : null,
    shot_type: opt.dataset.shot || (type.startsWith("free_throw") ? "ft" : type.includes("shot") ? "2pt" : null),
    made: type.endsWith("made"),
    rebound_type: null,
  };
  if (!old || $("#evT").value.trim() !== momentClock(old.t)) {       // an untouched time keeps its exact frame
    body.t = timeS;
    body.frame_index = Math.round(timeS * (state.job?.fps || state.result?.media?.fps || 30));
  }
  if (type === "rebound") {                       // own team's miss before it: offensive
    const miss = state.events.filter((event) => /missed$/.test(event.type) && event.t <= timeS + 0.3 && event.id !== old?.id).pop();
    body.rebound_type = miss ? (miss.team === team ? "offensive" : "defensive") : null;
  }
  if (old && (old.type !== type || type === "rebound" || ofTeam(old))) body.detail = body.rebound_type ? `${body.rebound_type} rebound` : "";
  else if (!old && body.rebound_type) body.detail = `${body.rebound_type} rebound`;
  if (whole) body.detail = `team ${type}`;
  const helper = type === "shot_made" && $("#evHelper").value ? Number($("#evHelper").value) : null;
  if (old && (helper !== null || old.assisted_by_track != null)) body.assisted_by_track = helper;
  try {
    const saved = await api(`/api/jobs/${state.jobId}/events${old ? `/${old.id}` : ""}`,
      { method: old ? "PATCH" : "POST", body: JSON.stringify(body) });
    if (!old && helper !== null) await api(`/api/jobs/${state.jobId}/events/${saved.id}`, { method: "PATCH", body: JSON.stringify({ assisted_by_track: helper }) });
    $("#eventForm").classList.add("hidden");
    state.editing = null;
    await refreshResult();
    if (state.teamFilter && team !== state.teamFilter) { showTeam(""); renderEvents(); }     // don't hide what was just saved
    toast(old ? "기록을 수정했습니다" : "기록을 추가했습니다", "ok");
    document.dispatchEvent(new Event("play-saved"));
  } catch (err) { toast(err.message, "error"); }
}

async function refreshResult() {
  state.result = await api(`/api/jobs/${state.jobId}/result`);
  state.events = state.result.events || [];
  state.tracks = state.result.tracks || [];
  state.box = await api(`/api/jobs/${state.jobId}/stats`);
  renderStats();
  renderEvents();
  renderPlays();
}

async function resultChanged() {
  if (state.job?.kind === "game" && state.gameBox && state.game) return showGameBox(state.jobId, state.game.teams);
  if (!state.result) return;
  const id = state.jobId;
  await refreshResult();
  if (id !== state.jobId) return;
  state.plays = state.result.plays || [];
  const play = state.plays.find((each) => each.id === state.selectedPlay?.id);
  renderPlays();
  // the open play is only redrawn when nobody is watching or correcting it
  if (play && !state.playing && !$("#playEdit").contains(document.activeElement)) {
    selectPlay(play, { t: Math.min(Math.max(state.t, play.start_t), play.end_t) });
  }
}

function seekTo(timeS, lead = 0) {
  if ($("#video").readyState === 0 && $("#video").addEventListener) {      // just opened: it would start at 0:00
    $("#video").addEventListener("loadedmetadata", () => seekTo(timeS, lead), { once: true });
    if (!document.body.classList.contains("shared")) return;             // there the video may never come, the court still moves
  }
  const video = $("#video");
  const offset = Number(state.job?.trim_start_s) || 0;
  video.currentTime = Math.max(0, timeS - lead + ($("#overlayToggle").checked ? 0 : offset));
  video.play().catch(() => {});
  const play = state.plays.find((play) => play.start_t <= timeS && play.end_t >= timeS);
  if (play) selectPlay(play, { keepPlaying: false, t: Math.max(play.start_t, timeS - lead) });
}

/* --------------------------------------------------------- calibration */
function setupCalibrationRange() {
  const dur = state.result?.media?.duration_s || state.job?.duration_s || 100;
  const slider = $("#calibTime");
  slider.max = dur.toFixed(1);
  state.calib.time = Math.min(state.calib.time, dur);
  $("#calibTimeLabel").textContent = fmtTime(state.calib.time);
}

function resetCalibration() {
  Object.assign(state.calib, { time: 0, points: [], pick: null, preview: null, frames: null, frameTime: undefined, shown: null, court: null, courtAsked: null });
  $("#calibImage").removeAttribute("src");
  $("#calibTime").value = 0;
  $("#calibFrames").innerHTML = "";
  drawCalibration();
  placeCalibration(false);
}

// A new video is calibrated before it is analysed: the same card, moved to the
// top of the page. Afterwards it goes back below the results.
function placeCalibration(first) {
  state.calibrating = first;
  $(first ? "#calibFirstSlot" : "#calibSlot").append($("#lineupCard"), $("#calibCard"));
  $("#calibToggle").classList.toggle("hidden", first);
  $("#calibBody").classList.toggle("hidden", !first);
  $("#calibToggle").textContent = "열기";
  $("#calibRunHint").textContent = first
    ? "기준 화면을 저장한 뒤 분석을 시작하세요. 나중에 추가하면 처음부터 다시 분석해야 합니다."
    : "재분석은 같은 영상을 다시 처리합니다 (원본 FPS 기준).";
  renderCalibrationAnchors();
  if (!first) return;
  $("#tabReview").classList.add("hidden");
  $("#tabPlaybook").classList.add("hidden");
  setupCalibrationRange();
  suggestFrames();
}

const anchoredAt = (timeS) => (state.calib.anchors || []).some((anchor) => Math.abs((anchor.time_s || 0) - timeS) < 2);   // the slider may be nudged to a clearer moment

async function suggestFrames() {
  const id = state.jobId, calib = state.calib;
  if (!id || calib.frames) return;
  calib.frames = [];
  $("#calibFrames").innerHTML = `<p class="hint working">맞추기 좋은 프레임을 찾는 중… (1분 이내)</p>`;
  let found = null;
  try { found = await api(`/api/jobs/${id}/calibrate/suggest`); } catch (_) { /* pick by hand */ }
  if (id !== state.jobId) return;
  calib.frames = found?.frames || [];
  calib.covered = found?.covered || 0;
  renderSuggested();
  nextSuggested();
}

function renderSuggested() {
  const { frames, covered, frameTime } = state.calib;
  if (!frames) return;
  $("#calibFrames").innerHTML = frames.length ? `
    <p class="hint">추천 프레임 ${frames.length}장을 차례로 맞추면 영상의 약 ${Math.round(covered * 100)}%가 연결됩니다.</p>
    <div class="calib-thumbs">${frames.map((still, index) => `
      <button type="button" data-frame="${still.time_s}" class="${anchoredAt(still.time_s) ? "done" : ""}${frameTime === still.time_s ? " current" : ""}">
        <img src="/api/jobs/${state.jobId}/frame?t=${still.time_s}&width=240" alt="" />
        <span>${anchoredAt(still.time_s) ? "✓" : index + 1} · ${fmtTime(still.time_s)}</span></button>`).join("")}</div>`
    : `<p class="hint">추천 프레임을 찾지 못했습니다. 슬라이더로 직접 선택해 주세요.</p>`;
  $$("[data-frame]").forEach((button) => button.addEventListener("click", () => openSuggested(Number(button.dataset.frame))));
}

async function openSuggested(timeS) {
  state.calib.time = timeS;
  $("#calibTime").value = timeS;
  $("#calibTimeLabel").textContent = fmtTime(timeS);
  await grabCalibrationFrame();
}

function nextSuggested() {
  if (state.calib.points.length || state.calib.shown) return;   // never drop clicks in progress
  const next = (state.calib.frames || []).find((frame) => !anchoredAt(frame.time_s));
  if (next) openSuggested(next.time_s);
}

async function grabCalibrationFrame() {
  if (!state.jobId) return;
  const img = $("#calibImage");
  try {
    if (!state.court?.landmarks) state.court = await api("/api/court/geometry");
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error("프레임을 가져올 수 없습니다 (영상 파일 확인)"));
      img.src = `/api/jobs/${state.jobId}/frame?t=${state.calib.time}&width=1920&_=${Date.now()}`;
    });
  } catch (err) { return toast(err.message, "error"); }
  state.calib.frameTime = state.calib.time;      // the slider may move afterwards
  if (state.calib.shown) { state.calib.shown = null; renderCalibrationAnchors(); }
  state.calib.points = [];
  $$("[data-frame]").forEach((button) => button.classList.toggle("current", Number(button.dataset.frame) === state.calib.frameTime));
  calibChanged();
}

const markOf = (id) => (state.court?.landmarks || []).find((mark) => mark.id === id);

function calibPos(ev) {
  const rect = $("#calibImage").getBoundingClientRect();
  return [(ev.clientX - rect.left) / rect.width, (ev.clientY - rect.top) / rect.height];
}

function calibPointerDown(ev) {
  const calib = state.calib;
  if (!$("#calibImage").naturalWidth || calib.frameTime === undefined) return;
  const [left, top] = calibPos(ev);
  if (left < 0 || left > 1 || top < 0 || top > 1) return;
  ev.preventDefault();
  const rect = $("#calibImage").getBoundingClientRect();
  const near = calib.points.find((point) => Math.hypot((point.x - left) * rect.width, (point.y - top) * rect.height) < 12);
  if (near) {
    calib.drag = near;                               // move an existing point
    calib.pick = near.id;
  } else {
    if (!calib.pick) return toast("먼저 코트 지도에서 지점을 선택하세요", "error");
    calib.points = calib.points.filter((point) => point.id !== calib.pick);
    calib.drag = { id: calib.pick, x: left, y: top };
    calib.points.push(calib.drag);
  }
  ev.currentTarget.setPointerCapture(ev.pointerId);
  drawCalibration();
}

function calibPointerMove(ev) {
  const calib = state.calib;
  const [left, top] = calibPos(ev);
  if (calib.frameTime === undefined || left < 0 || left > 1 || top < 0 || top > 1) return;
  if (calib.drag) { calib.drag.x = left; calib.drag.y = top; drawCalibration(); }
  // loupe: 4x of the full-resolution still, placed away from the cursor
  const img = $("#calibImage"), loupe = $("#calibLoupe"), pen = loupe.getContext("2d");
  const size = loupe.width, src = size / 4;
  loupe.classList.remove("hidden");
  loupe.style.left = left > 0.5 ? "8px" : "auto";
  loupe.style.right = left > 0.5 ? "auto" : "8px";
  pen.fillStyle = "#05080c"; pen.fillRect(0, 0, size, size);
  pen.drawImage(img, left * img.naturalWidth - src / 2, top * img.naturalHeight - src / 2, src, src, 0, 0, size, size);
  pen.strokeStyle = "#ff9d3f"; pen.lineWidth = 1;
  pen.beginPath(); pen.moveTo(size / 2, 0); pen.lineTo(size / 2, size); pen.moveTo(0, size / 2); pen.lineTo(size, size / 2); pen.stroke();
}

function calibPointerUp() {
  if (!state.calib.drag) return;
  state.calib.drag = null;
  state.calib.pick = null;
  calibChanged();
}

function calibPayload() {
  const img = $("#calibImage"), pts = state.calib.points;
  return {
    image_size: [img.naturalWidth, img.naturalHeight],
    image_points: pts.map((point) => [point.x * img.naturalWidth, point.y * img.naturalHeight]),
    court_points: pts.map((point) => { const mark = markOf(point.id); return [mark.x, mark.y]; }),
    landmarks: pts.map((point) => point.id),
  };
}

async function calibChanged() {
  const calib = state.calib;
  const seq = calib.seq = (calib.seq || 0) + 1;
  calib.preview = null;
  drawCalibration();
  if (calib.points.length < 4) return;
  try {
    const preview = await api(`/api/jobs/${state.jobId}/calibrate/preview`,
      { method: "POST", body: JSON.stringify(calibPayload()) });
    if (seq === calib.seq) { calib.preview = preview; drawCalibration(); }
  } catch (err) { toast(err.message, "error"); }
}

function drawCalibration() {
  const calib = state.calib;
  if (calib.shown) return drawCourtView();
  $("#courtMoments").classList.add("hidden");
  const pc = (share) => (share * 100).toFixed(2);
  let html = "";
  (calib.preview?.lines || []).forEach((ln) => {
    html += `<polyline points="${ln.map(([across, down]) => `${pc(across)},${pc(down)}`).join(" ")}" class="calib-line"/>`;
  });
  calib.points.forEach((point, index) => {
    const off = (calib.preview?.errors_px?.[index] || 0) > 15;
    html += `<path d="M ${pc(point.x)} ${pc(point.y)} h 0" class="calib-dot${off ? " off" : ""}"/>`;
  });
  $("#calibOverlay").innerHTML = html;

  if (state.court?.landmarks) {
    const flipY = (down) => (15 - down).toFixed(2);
    const placed = new Set(calib.points.map((point) => point.id));
    $("#calibMap").innerHTML = state.court.lines.map((ln) =>
      `<polyline points="${ln.map(([across, down]) => `${across},${flipY(down)}`).join(" ")}" class="map-line"/>`).join("")
      + state.court.landmarks.map((mark) => `<g data-mark="${mark.id}" class="map-mark${placed.has(mark.id) ? " placed" : ""}${calib.pick === mark.id ? " picked" : ""}${mark.exact ? "" : " approx"}">
        <title>${mark.label}</title><circle cx="${mark.x}" cy="${flipY(mark.y)}" r="0.75" class="hit"/><circle cx="${mark.x}" cy="${flipY(mark.y)}" r="0.34"/></g>`).join("");
  }
  $("#calibPick").textContent = calib.pick ? `${markOf(calib.pick)?.label} → 영상에서 클릭하세요` : "지도에서 지점을 선택하세요";

  const hasFull = (calib.anchors || []).some((anchor) => (anchor.image_points || []).length >= 4);
  const errs = calib.preview?.errors_px;
  let msg = "먼저 프레임을 가져오세요";
  if (calib.frameTime !== undefined) {
    msg = `${calib.points.length}점`;
    if (errs && errs.length === 4) {
      // four points always fit perfectly, so an error of 0 would mean nothing
      msg += " · 초록 선이 실제 코트 라인과 겹치는지 확인하세요 (5점부터 오차가 계산됩니다)";
    } else if (errs) {
      const mean = errs.reduce((sum, error) => sum + error, 0) / errs.length;
      msg += ` · 평균 오차 ${mean.toFixed(1)}px${mean > 15 ? " · 빨간 점의 위치나 지점 선택을 확인하세요" : ""}`;
    } else if (calib.points.length >= 4) msg += " · 세 점이 한 직선 위에 있습니다. 다른 지점을 추가하세요";
    else if (hasFull && calib.points.length >= 2) msg += " · 보정용 기준 화면으로 저장할 수 있습니다";
    else msg += ` · ${4 - calib.points.length}점 더 필요합니다`;
  }
  $("#calibStatus").textContent = msg;
}

async function saveCalibration() {
  const calib = state.calib;
  if (!state.jobId || calib.frameTime === undefined) return toast("먼저 프레임을 가져오세요", "error");
  const fps = state.job?.source_fps || 30;
  try {
    const saved = await api(`/api/jobs/${state.jobId}/calibrate`, {
      method: "POST",
      body: JSON.stringify({ ...calibPayload(), frame_idx: Math.round(calib.frameTime * fps),
        time_s: calib.frameTime, note: `${calib.points.length}점` }),
    });
    const data = await api(`/api/jobs/${state.jobId}`);
    calib.anchors = data.calibration || [];
    renderCalibrationAnchors();
    const err = calib.points.length > 4 ? saved.reprojection_error_px : null;
    toast(`기준 화면 저장됨${err == null ? "" : ` (오차 ${err}px)`}${state.calibrating ? "" : " · 재분석하면 적용됩니다"}`, "ok");
    calib.points = [];
    calibChanged();
    nextSuggested();
  } catch (err) { toast(`기준 화면 저장 실패: ${err.message}`, "error"); }
}

function renderCalibrationAnchors() {
  const anchors = state.calib.anchors || [];
  $("#calibChip").textContent = `기준 화면 ${anchors.length}개`;
  $("#calibReanalyze").textContent = !state.calibrating ? "기준 화면을 적용해 재분석"
    : anchors.length ? `기준 화면 ${anchors.length}개로 분석 시작` : "코트 설정 없이 분석 시작";
  renderSuggested();
  $("#calibAnchors").innerHTML = anchors.length ? anchors.map((anchor) => `
    <li><button type="button" class="anchor-open${state.calib.shown?.frame_idx === anchor.frame_idx ? " current" : ""}" data-show-anchor="${anchor.frame_idx}" title="저장된 점과 추정한 코트를 봅니다">${fmtTime(anchor.time_s || 0)} · frame ${anchor.frame_idx} <span class="muted">${anchor.note || ""}</span></button>
      <button class="icon-btn" data-anchor="${anchor.frame_idx}">삭제</button></li>`).join("")
    : `<li class="muted">아직 기준 화면이 없습니다</li>`;
  $$("[data-anchor]").forEach((btn) => btn.addEventListener("click", async () => {
    await api(`/api/jobs/${state.jobId}/calibration/${btn.dataset.anchor}`, { method: "DELETE" });
    const data = await api(`/api/jobs/${state.jobId}`);
    state.calib.anchors = data.calibration || [];
    if (state.calib.shown) closeCourtView();
    renderCalibrationAnchors();
  }));
  $$("[data-show-anchor]").forEach((btn) => btn.addEventListener("click", () => showCourt({ frame_idx: Number(btn.dataset.showAnchor) })));
}

/* A saved anchor, or a moment of the video, with the court as the app sees it:
 * orange = the saved point, green = the estimated court, pink = the hoops. */
async function showCourt(what) {
  const calib = state.calib, id = state.jobId, img = $("#calibImage");
  if (calib.points.length && !calib.shown && !confirm("아직 저장하지 않은 점이 지워집니다. 계속할까요?")) return;
  Object.assign(calib, { shown: what, points: [], pick: null, preview: null, frameTime: undefined });
  calib.seq = (calib.seq || 0) + 1;                 // a late answer about the old points is dropped
  try {
    if (!state.court?.landmarks) state.court = await api("/api/court/geometry");
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error("프레임을 가져올 수 없습니다 (영상 파일 확인)"));
      img.src = what.frame_idx === undefined ? `/api/jobs/${id}/frame?t=${what.time_s}&width=1920`
        : `/api/jobs/${id}/calibration/${what.frame_idx}/still`;
    });
  } catch (err) { return toast(err.message, "error"); }
  if (id !== state.jobId || calib.shown !== what) return;
  renderCalibrationAnchors();
  drawCalibration();
  const made = JSON.stringify(calib.anchors);
  if (calib.court?.made === made || calib.courtAsked === made) return;
  calib.courtAsked = made;
  calib.court = null;
  drawCalibration();
  let court;
  try { court = await api(`/api/jobs/${id}/calibrate/view`); }
  catch (err) { court = { failed: true, anchors: [], moments: [] }; }
  if (id !== state.jobId || calib.courtAsked !== made) return;
  calib.courtAsked = null;
  calib.court = { ...court, made };
  if (calib.shown) drawCalibration();
}

function closeCourtView() {
  Object.assign(state.calib, { shown: null, court: null, courtAsked: null });
  $("#calibImage").removeAttribute("src");
  renderCalibrationAnchors();
  drawCalibration();
}

function drawCourtView() {
  const { shown, court, anchors, courtAsked } = state.calib;
  const img = $("#calibImage"), pc = (share) => (share * 100).toFixed(2);
  const saved = shown.frame_idx === undefined ? null : anchors.find((anchor) => anchor.frame_idx === shown.frame_idx);
  const found = !court ? null : saved ? court.anchors.find((anchor) => anchor.frame_idx === shown.frame_idx)
    : court.moments.find((moment) => moment.time_s === shown.time_s);
  const path = (ln, kind) => `<polyline points="${ln.map(([across, down]) => `${pc(across)},${pc(down)}`).join(" ")}" class="${kind}"/>`;
  const far = [];
  let html = (found?.lines || []).map((ln) => path(ln, "calib-line")).join("") + (found?.hoops || []).map((ln) => path(ln, "calib-hoop")).join("");
  (saved?.image_points || []).forEach(([across, down], index) => {
    const spot = [across / img.naturalWidth, down / img.naturalHeight], point = found?.points?.[index];
    const off = point?.used && point.off_px > 30;
    if (off) far.push(markOf(point.landmark)?.label || point.landmark);
    if (point) html += path([spot, point.expected], "calib-miss");
    html += `<path d="M ${pc(spot[0])} ${pc(spot[1])} h 0" class="calib-dot${off ? " off" : ""}"/>`;
  });
  $("#calibOverlay").innerHTML = html;

  const says = [];
  if (courtAsked) says.push(`<span class="working">저장된 점과 영상으로 코트를 맞추는 중… (1분쯤)</span>`);
  else if (!court) says.push("");
  else if (court.failed) says.push("코트를 확인하지 못했습니다");
  else if (court.length === null) says.push("저장된 점만으로는 코트를 맞추지 못했습니다");
  else {
    says.push(`<strong>${court.sure ? "코트를 찾았습니다" : "코트가 아직 확실하지 않습니다"}</strong>`,
      `길이 약 ${court.length} m`, `점 오차 보통 ${Math.round(court.clicks_px)}px`);
    if (!found?.lines) says.push("이 화면은 영상과 연결되지 않았습니다");
  }
  if (court && !court.sure && !court.failed) {
    says.push(court.ends.length > 1 ? "양쪽 골대 쪽을 더 찍어 주세요" : court.ends[0] === "L" ? "왼쪽 골대 쪽을 더 찍어 주세요" : "오른쪽 골대 쪽을 더 찍어 주세요");
  }
  const joined = (texts) => texts.filter(Boolean).map((text) => `<span>${text}</span>`).join(" · ");
  $("#calibStatus").innerHTML = joined(says) + (far.length ? ` · <span>이 점을 확인하세요:</span> ${joined(far)}` : "");
  const strip = $("#courtMoments");
  strip.classList.remove("hidden");
  strip.innerHTML = `<p class="hint"><span>주황 점: 저장한 점</span> · <span>초록 선: 추정한 코트</span> · <span>분홍 원: 추정한 골대</span></p>`
    + (court?.moments?.length ? `<p class="hint">영상의 다른 순간에서도 확인하세요</p><div class="moment-row">${court.moments.map((moment) =>
      `<button type="button" class="btn ghost small${shown.time_s === moment.time_s ? " current" : ""}" data-moment="${moment.time_s}">${fmtTime(moment.time_s)}</button>`).join("")}</div>` : "");
  $$("#calibCard [data-moment]").forEach((button) => button.addEventListener("click", () => showCourt({ time_s: Number(button.dataset.moment) })));
}

async function reanalyze() {
  if (!state.jobId) return;
  const first = state.calibrating;
  if (!first && !confirm("기준 화면을 적용해 같은 영상을 다시 분석할까요? (원본 FPS 설정 유지)")) return;
  if (!await courtIsFine()) return;
  try {
    await api(`/api/jobs/${state.jobId}/reanalyze`, { method: "POST", body: JSON.stringify({}) });
    toast(first ? "분석을 시작합니다" : "재분석을 대기열에 넣었습니다", "ok");
    await openJob(state.jobId, { autoWatch: true });
    $("#jobCard").scrollIntoView({ behavior: "smooth", block: "center" });
  } catch (err) { toast(err.message, "error"); }
}

async function quickUpdate() {
  if (!state.jobId || !confirm("선수와 공은 다시 찾지 않고 코트와 플레이만 새로 계산할까요? 입력한 이름과 수정한 플레이는 유지됩니다.")) return;
  try {
    await api(`/api/jobs/${state.jobId}/update`, { method: "POST" });
    toast("업데이트를 대기열에 넣었습니다", "ok");
    await openJob(state.jobId, { autoWatch: true });
    $("#jobCard").scrollIntoView({ behavior: "smooth", block: "center" });
  } catch (err) { toast(err.message, "error"); }
}

const teamsOf = (job) => {
  const { home, away } = job.team_names || {};
  return home && away && !(home === "Home" && away === "Away") ? `${home} vs ${away}` : "";
};

// The name turns into a text box: Enter or leaving it saves, Escape cancels.
async function renameJob() {
  const title = prompt("이름", state.job?.title || "");
  if (title === null || !state.job) return;
  try {
    const saved = (await api(`/api/jobs/${state.job.id}`, { method: "PATCH", body: JSON.stringify({ title: title.trim() }) })).job;
    state.job.title = saved.title;
    $("#jobTitle").textContent = saved.title;
    $("#gameTitle").textContent = saved.title;
    nameVideo();
    toast("이름을 저장했습니다", "ok");
  } catch (err) { toast(err.message, "error"); }
}

// back to the first page without loading it anew: an upload goes on
function goHome() {
  state.jobId = null;
  state.result = null;
  state.job = null;
  placeCalibration(false);
  for (const video of [$("#video"), $("#playVideo")]) { video.pause(); video.removeAttribute("src"); video.load(); }
  ["#jobCard", "#gameCard", "#gameBar", "#quarterHead", "#quarterTabs", "#mainTabs", "#tabReview", "#tabPlaybook"].forEach((selector) => $(selector).classList.add("hidden"));
  document.body.classList.remove("has-result", "job-open");
  $("#opening").classList.add("hidden");
  document.dispatchEvent(new Event("at-home"));
  window.scrollTo(0, 0);
  watch();
}

async function deleteJob(job) {
  if (!confirm(`"${job.title || job.filename}" 작업을 삭제할까요?\n결과와 앱에 저장된 영상 사본이 모두 지워지며 되돌릴 수 없습니다.${
    job.kind === "game" ? `\n나눠 분석한 쿼터들도 함께 지워집니다.` : ""}`)) return;
  try {
    await api(`/api/jobs/${job.id}`, { method: "DELETE" });
    toast("작업을 삭제했습니다", "ok");
    if (state.jobId === job.id) return goHome();
    document.dispatchEvent(new Event("at-home"));
  } catch (err) { toast(`삭제 실패: ${err.message}`, "error"); }
  await watch();
}

async function stopAnalysis() {
  const id = state.jobId;
  if (!id || !confirm("이 분석을 중단할까요? 지금까지 진행된 내용은 저장되지 않습니다.")) return;
  try {
    state.stopping = id;
    $("#stopBtn").disabled = true;
    await api(`/api/jobs/${id}/cancel`, { method: "POST" });
  } catch (err) {
    state.stopping = null;
    toast(err.message, "error");
  }
  await watch();
}

/* ------------------------------------------------------------- playbook */
// Many gyms are shorter than 28 m. Results are stored on a 28 m drawing; the
// playbook puts them back so that a metre is a metre everywhere on the court.
const FULL_M = 28, END_M = 8.4;
const courtX = (length) => (metres) => 40 + ((FULL_M - length) / 2 + metres) * 40;

function toTrueCourt(play) {
  const length = play.court_length || FULL_M;
  if (length === FULL_M || play.true_court) return play;
  play.true_court = true;
  const endZone = Math.min(END_M, length / 2 - 0.5);
  const back = (metres) => (metres <= endZone ? metres : metres >= FULL_M - endZone ? metres + length - FULL_M : endZone + ((metres - endZone) * (length - 2 * endZone)) / (FULL_M - 2 * endZone));
  [...(play.players || []).map((player) => player.points || []), play.ball || []].forEach((pts) => pts.forEach((point) => { point.x = back(point.x); }));
  [...(play.passes || []), ...(play.shots || [])].forEach((shot) => ["from_xy", "to_xy"].forEach((key) => {
    if (shot[key]) shot[key] = [back(shot[key][0]), shot[key][1]];
  }));
  return play;
}

function courtLines(length) {
  const scale = 40, PAD = 40;
  const toX = courtX(length);
  // the ends keep their size, the circle keeps its shape, only the space between shrinks
  const place = (metres) => (metres <= END_M ? metres : Math.abs(metres - FULL_M / 2) < 2.5 ? metres - FULL_M / 2 + length / 2 : metres >= FULL_M - END_M ? metres + length - FULL_M : (metres * length) / FULL_M);
  const toY = (metres) => (15 - metres) * scale + PAD;
  let html = `
    <rect x="0" y="0" width="1200" height="680" fill="var(--floor-out)"/>
    <rect x="${toX(0)}" y="${toY(15)}" width="${length * scale}" height="${15 * scale}" fill="var(--floor)" stroke="var(--floor-line)" stroke-width="2"/>`;
  const geom = state.court || {};
  const lines = geom.lines || [];
  lines.slice(1).forEach((poly) => {
    const line = poly.map(([metres, across], index) => `${index ? "L" : "M"} ${toX(place(metres)).toFixed(1)} ${toY(across).toFixed(1)}`).join(" ");
    html += `<path d="${line}" fill="none" stroke="var(--floor-line)" stroke-width="1.6" opacity=".8"/>`;
  });
  (geom.hoops || [[1.575, 7.5], [26.425, 7.5]]).map(([hx, hy]) => [place(hx), hy]).forEach(([hx, hy]) => {
    html += `<circle cx="${toX(hx)}" cy="${toY(hy)}" r="5" fill="#ff9d3f"/>`;
    html += `<circle cx="${toX(hx)}" cy="${toY(hy)}" r="11" fill="none" stroke="#ff9d3f" stroke-width="1.2" opacity=".5"/>`;
  });
  return html;
}

// the court of this gym with room around it for a throw-in
const MARGIN_M = 1.7;
const courtBox = (length) => `${courtX(length)(0) - MARGIN_M * 40} ${40 - MARGIN_M * 40} ${(length + 2 * MARGIN_M) * 40} ${(15 + 2 * MARGIN_M) * 40}`;

// beside a video both get the same height: neither has room to spare
function courtShape(box, length) {
  const shape = ((length + 2 * MARGIN_M) / (15 + 2 * MARGIN_M)).toFixed(3);
  box.style.setProperty("--court", shape);
  box.style.setProperty("--court-part", `${shape}fr`);
}

function drawCourt(length = FULL_M) {
  $("#courtSvg").setAttribute("viewBox", courtBox(length));
  courtShape($("#tabPlaybook"), length);
  $("#courtSvg").innerHTML = courtLines(length) + `<g id="playLayer"></g>`;
}

async function loadCourt() {
  try {
    state.court = await api("/api/court/geometry");
    drawCourt();
  } catch (_) { /* defaults are baked into drawCourt */ }
}

const INBOUND_LABEL = {
  far_side_inbound: "Far Side Inbound",
  sideline_inbound: "Sideline Inbound",
  offensive_inbound: "Offensive Inbound",
  inbound: "Inbound",
};

const DEFENSE_LABEL = {
  man_to_man: "Man-to-Man",
  "2-3_zone": "2-3 Zone",
  "3-2_zone": "3-2 Zone",
  "1-3-1_zone": "1-3-1 Zone",
  full_court_press: "Full-Court Press",
  zone: "Zone",
};

// which video this is, above the video and above the play
function nameVideo() {
  const name = state.job?.title || state.job?.filename || "";
  $("#quarterTitle").textContent = name;
  $("#videoTitle").textContent = name || "경기 영상";
  $("#videoTitle").title = $("#playJob").textContent = name;
}

/* A play corrected by hand (backend/plays_edit.py). */
function showPlayEdit() {
  const play = state.plays.find((play) => play.id === state.selectedPlay?.id);
  $("#playEdit").classList.toggle("hidden", !play);
  if (!play) return;
  const index = state.plays.indexOf(play);
  $("#playJoinPrev").disabled = index <= 0;
  $("#playJoinNext").disabled = index >= state.plays.length - 1;
  $("#playStart").value = momentClock(play.start_t);
  $("#playEnd").value = momentClock(play.end_t);
  $("#playTeam").value = play.team_in_possession || "";
  $("#playResult").value = play.outcome;
  $("#playRestore").classList.toggle("hidden", !state.plays.some((play) => play.edited));
}

async function changePlay(body) {
  const id = state.selectedPlay?.id;
  if (!id) return;
  const at = state.t, buttons = $$("#playEdit button");
  buttons.forEach((button) => { button.disabled = true; });           // one at a time
  try {
    const { play_id: kept } = await api(`/api/jobs/${state.jobId}/plays/${id}/edit`, { method: "POST", body: JSON.stringify(body) });
    await refreshResult();
    state.plays = state.result.plays || [];
    loadKinds();
    const play = state.plays.find((play) => play.id === kept) || state.plays.find((play) => play.end_t >= at) || state.plays[state.plays.length - 1];
    if (play) selectPlay(play, { t: Math.min(Math.max(at, play.start_t), play.end_t) });
    else renderPlays();
    toast("플레이를 수정했습니다", "ok");
  } catch (err) { toast(err.message, "error"); }
  buttons.forEach((button) => { button.disabled = false; });
  showPlayEdit();
}

function savePlayEdit() {
  const play = state.selectedPlay;
  const start = readMoment($("#playStart").value), end = start === null ? null : readMoment($("#playEnd").value);
  if (end === null) return;
  const body = { action: "change" };
  if ($("#playStart").value.trim() !== momentClock(play.start_t)) body.start_t = start;
  if ($("#playEnd").value.trim() !== momentClock(play.end_t)) body.end_t = end;
  if ($("#playTeam").value !== (play.team_in_possession || "")) body.team = $("#playTeam").value;
  if ($("#playResult").value !== play.outcome) body.outcome = $("#playResult").value;
  if (Object.keys(body).length > 1) changePlay(body);
}

function setupPlayEdit() {
  $("#playJoinPrev").addEventListener("click", () => changePlay({ action: "merge_prev" }));
  $("#playJoinNext").addEventListener("click", () => changePlay({ action: "merge_next" }));
  $("#playSplit").addEventListener("click", () => changePlay({ action: "split", t: state.t }));
  $("#playStartHere").addEventListener("click", (event) => { event.preventDefault(); $("#playStart").value = momentClock(state.t); });
  $("#playEndHere").addEventListener("click", (event) => { event.preventDefault(); $("#playEnd").value = momentClock(state.t); });
  $("#playSaveEdit").addEventListener("click", savePlayEdit);
  $("#playDelete").addEventListener("click", () => { if (confirm("이 플레이를 목록에서 삭제할까요?")) changePlay({ action: "delete" }); });
  $("#playRestore").addEventListener("click", () => {
    if (confirm("이 영상에서 고친 플레이를 모두 분석 직후 상태로 되돌릴까요?")) changePlay({ action: "restore" });
  });
}

function renderPlays() {
  const teamFilter = $("#playTeamFilter")?.value || "all";
  const inboundFilter = $("#playInboundFilter")?.value || "all";
  const defFilter = $("#playDefenseFilter")?.value || "all";
  const filtered = state.plays.filter((play) => {
    if (teamFilter !== "all" && play.team_in_possession !== teamFilter) return false;
    if (inboundFilter === "any_inbound" && !play.inbound_type) return false;
    if (inboundFilter !== "all" && inboundFilter !== "any_inbound" && play.inbound_type !== inboundFilter) return false;
    if (defFilter !== "all" && play.defense_formation !== defFilter) return false;
    return true;
  });
  $("#playCount").textContent = filtered.length === state.plays.length
    ? `${state.plays.length}`
    : `${filtered.length}/${state.plays.length}`;
  const list = $("#playList");
  if (!filtered.length) {
    list.innerHTML = `<p class="hint">${state.plays.length ? "필터에 맞는 플레이가 없습니다." : "플레이가 감지되지 않았습니다. 기준 화면을 추가해 재분석해 보세요."}</p>`;
    return;
  }
  const row = (play) => {
    const conf = playConfidence(play), kind = state.kinds?.[play.id];
    const inb = play.inbound_type ? ` · ${INBOUND_LABEL[play.inbound_type] || play.inbound_type}` : "";
    const def = play.defense_formation && play.defense_formation !== "unknown"
      ? ` · ${DEFENSE_LABEL[play.defense_formation] || play.defense_formation}${play.defense_confidence != null ? ` (${pct(play.defense_confidence)})` : ""}`
      : play.defense_formation ? " · 수비 불확실" : "";
    const why = kind ? `<span class="p-sub p-kind"><span>${escapeHtml(kind.moved ? "직접 옮김" : kind.name || LINE_LABEL[kind.kind === "inbound" && kind.line] || KIND_LABEL[kind.kind] || "")}</span>${kind.finished ? "" : " <span>미완성</span>"}</span>` : "";
    const move = kind ? `<button class="btn ghost small" type="button" data-move="${play.id}">${kind.in_playbook ? "빼기" : "플레이북에 넣기"}</button>` : "";
    return `<div class="play-item ${state.selectedPlay?.id === play.id ? "active" : ""}" data-play="${play.id}">
      <span class="p-label"><span><span>${escapeHtml(playLabel(play))}</span>${play.review ? ` <span class="unreviewed">검토 전</span>` : ""}</span>${why}
        <span class="p-sub">${fmtMoment(play.start_t)}–${fmtMoment(play.end_t)} ${play.play_name ? ` · ${outcomeText(play)}` : ""}${escapeHtml(inb + def)}</span></span>
      ${move || `<span class="chip ${conf > 0.6 ? "good" : conf > 0.3 ? "warn" : "bad"}">코트 인식 ${pct(conf)}</span>`}
    </div>`;
  };
  if (state.kinds) {
    const book = filtered.filter((play) => state.kinds[play.id]?.in_playbook), others = filtered.filter((play) => !state.kinds[play.id]?.in_playbook);
    $("#playCount").textContent = `${book.length}`;
    list.innerHTML = `${book.map(row).join("") || `<p class="hint">플레이북에 들어갈 플레이가 없습니다.</p>`}
      <details class="other-plays" ${state.othersOpen ? "open" : ""}><summary><span>그 밖의 공격</span> <span class="chip">${others.length}</span></summary>${others.map(row).join("")}</details>`;
    list.querySelector("details").addEventListener("toggle", ({ target }) => { state.othersOpen = target.open; });
  } else list.innerHTML = filtered.map(row).join("");
  $$("#playList [data-move]").forEach((button) => button.addEventListener("click", (event) => {
    event.stopPropagation();
    movePlay(button.dataset.move, !state.kinds[button.dataset.move].in_playbook);
  }));
  $$(".play-item").forEach((el) => el.addEventListener("click", () => {
    const play = state.plays.find((play) => play.id === el.dataset.play);
    const from = state.kinds?.[play?.id]?.start;                 // where the play itself begins
    if (play) selectPlay(play, from > play.start_t && from < play.end_t ? { t: from } : {});
  }));
}

// what belongs in the playbook and why the rest does not: pipeline/play_kinds.py
const KIND_LABEL = {
  set: "세트 플레이", inbound: "드로인 (위치 불분명)", fast_break: "속공", press_break: "프레스 돌파", handoff: "핸드오프 플레이일 수 있음",
  free_throws: "자유투", second_chance: "세컨드 찬스", lost: "슛 전에 공을 잃음", unclear: "화면에 잘 보이지 않음", open: "정해진 움직임 없음",
};

const LINE_LABEL = { sideline: "사이드라인 드로인", frontcourt_endline: "엔드라인 드로인", backcourt_endline: "백코트 엔드라인 드로인" };

async function loadKinds() {
  const job = state.jobId;
  let kinds = null;
  try { kinds = Object.fromEntries((await api(`/api/jobs/${job}/play-kinds`)).plays.map((row) => [row.id, row])); } catch (_) { /* the plain list is shown */ }
  if (job !== state.jobId) return;
  state.kinds = kinds;
  renderPlays();
}

async function movePlay(id, inPlaybook) {
  try {
    await api(`/api/jobs/${state.jobId}/play-kinds/${id}`, { method: "PUT", body: JSON.stringify({ in_playbook: inPlaybook }) });
    await loadKinds();
  } catch (err) { toast(err.message, "error"); }
}

function playConfidence(play) {
  const series = state.result?.homography?.confidence_series || [];
  if (!series.length) return 0;
  const stride = state.result?.homography?.confidence_stride || 1;
  const idx = Math.min(series.length - 1, Math.floor((play.start_frame || 0) / Math.max(stride, 1)));
  return series[idx] ?? 0;
}

function selectPlay(play, opts = {}) {
  state.selectedPlay = play && toTrueCourt(play);
  drawCourt(play?.court_length || FULL_M);
  state.playing = !!opts.keepPlaying;
  state.t = opts.t ?? play.start_t;
  $("#playTitle").textContent = playLabel(play);
  $("#playOutcome").textContent = outcomeText(play);
  $("#playOutcome").className = `chip ${play.points > 0 ? "good" : ""}`;
  const conf = playConfidence(play);
  $("#playLock").textContent = `코트 인식 ${pct(conf)}`;
  $("#playLock").className = `chip ${conf > 0.6 ? "good" : conf > 0.3 ? "warn" : "bad"}`;
  $("#playName").value = play.play_name || "";
  showPlayEdit();
  const scrub = $("#playScrub");
  scrub.min = play.start_t.toFixed(2);
  scrub.max = play.end_t.toFixed(2);
  scrub.value = state.t;
  $("#playBtn").textContent = "▶ 재생";
  renderPlays();
  renderPlayFrame(state.t);
}

/* The real video beside the court. While it is shown it is the clock: the court
 * draws whatever moment the video is at, so the two cannot drift apart. */
const playVideoOn = () => !!state.jobId && !!state.selectedPlay && $("#playVideoToggle").checked
  && !$("#tabPlaybook").classList.contains("hidden");
const playVideoOffset = () => ($("#playBoxesToggle").checked ? 0 : Number(state.job?.trim_start_s) || 0);

function syncPlayVideo() {
  const video = $("#playVideo"), on = playVideoOn();
  $("#tabPlaybook .playbook-grid").classList.toggle("with-video", $("#playVideoToggle").checked);
  $("#playBoxesToggle").closest("label").classList.toggle("hidden", !$("#playVideoToggle").checked);
  if (!on) { video.pause(); return; }
  const kind = $("#playBoxesToggle").checked ? "annotated" : "source";
  const src = `/api/jobs/${state.jobId}/video/${kind}?v=${encodeURIComponent(state.result?.generated_at || "")}`;
  if (video.dataset.src !== src) {
    video.dataset.src = src;
    video.src = src;
  }
  video.playbackRate = state.speed || 1;
  if (state.playing) return;
  video.pause();
  const want = state.t + playVideoOffset();
  if (video.readyState >= 1 && !video.seeking && Math.abs(video.currentTime - want) > 0.02) video.currentTime = want;
}

function startPlayVideo() {
  const video = $("#playVideo");
  video.currentTime = state.t + playVideoOffset();
  video.play().catch(() => {
    if (!state.playing || !playVideoOn()) return;        // paused or hidden before it could start
    state.playing = false;
    $("#playBtn").textContent = "▶ 재생";
  });
}

function togglePlayback() {
  if (!state.selectedPlay) return;
  state.playing = !state.playing;
  $("#playBtn").textContent = state.playing ? "⏸ 일시정지" : "▶ 재생";
  if (state.playing) {
    if (state.t >= state.selectedPlay.end_t - 0.05) state.t = state.selectedPlay.start_t;
    state.lastFrame = performance.now();
    cancelAnimationFrame(state.raf);
    syncPlayVideo();
    if (playVideoOn()) startPlayVideo();
    state.raf = requestAnimationFrame(tickPlay);
  } else {
    cancelAnimationFrame(state.raf);
    renderPlayFrame(state.t);
  }
}

function tickPlay(now) {
  if (!state.playing || !state.selectedPlay) return;
  const dt = Math.min((now - state.lastFrame) / 1000, 0.1);
  state.lastFrame = now;
  const video = $("#playVideo");
  if (!playVideoOn()) state.t += dt * state.speed;
  else if (!video.seeking && video.readyState >= 2) state.t = video.ended ? state.selectedPlay.end_t : Math.max(video.currentTime - playVideoOffset(), state.selectedPlay.start_t);
  if (state.t >= state.selectedPlay.end_t) {
    state.t = state.selectedPlay.end_t;
    state.playing = false;
    $("#playBtn").textContent = "▶ 재생";
  }
  renderPlayFrame(state.t);
  if (state.playing) state.raf = requestAnimationFrame(tickPlay);
}

function samplePath(points, timeS) {
  if (!points || !points.length) return null;
  if (timeS <= points[0].t) return points[0];
  if (timeS >= points[points.length - 1].t) return points[points.length - 1];
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= timeS) lo = mid; else hi = mid;
  }
  const before = points[lo], after = points[hi];
  const span = after.t - before.t || 1e-6;
  const share = (timeS - before.t) / span;
  return { t: timeS, x: before.x + (after.x - before.x) * share, y: before.y + (after.y - before.y) * share };
}

// Not seen for longer than this: out of the picture or hidden.
const UNSEEN_S = 0.35;
const FILL_S = 4;                                      // hidden no longer than this: on the straight line between both places (3 s: 0.8 m off on average)
const FORGET_S = 1;                                    // hidden for longer: at the edge of the gap for this long, then nowhere
/* Where a player is: { x, y, guess }, guess = not seen right now; null = not known. */
function placeAt(points, timeS) {
  if (!points || !points.length) return null;
  const near = (point) => (Math.abs(point.t - timeS) <= FORGET_S ? { t: timeS, x: point.x, y: point.y, guess: Math.abs(point.t - timeS) > UNSEEN_S } : null);
  let lo = 0, hi = points.length - 1;
  if (timeS <= points[0].t) return near(points[0]);
  if (timeS >= points[hi].t) return near(points[hi]);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= timeS) lo = mid; else hi = mid;
  }
  const before = points[lo], after = points[hi], gap = after.t - before.t;
  if (gap <= FILL_S) return { ...samplePath([before, after], timeS), guess: gap > UNSEEN_S };
  return near(timeS - before.t < after.t - timeS ? before : after);
}

/* ---------------------------------------------------------- coach's board
 * One play as numbered steps, cut at every pass. Usual signs: squiggle =
 * dribble, dashed = pass, solid = cut, flat end = screen, dotted = shot.
 * O = offence, X = defence. Everything comes from tracked positions; screens
 * are a guess from who stood still next to whom. */
const BOARD = { stepS: 6, moveM: 2, dribbleM: 1.5, near: 1.3 };
const OUT_M = 0.95;                                    // furthest outside a line anybody is drawn: clear of the line, and a whole circle still fits

// One believable run per player for the whole play: tracked feet jump when a
// player is hidden or mixed up with somebody else, so keep the chain of
// positions a person could really have run and smooth it. Where the track jumps
// for good, a new stretch begins; returns the stretches.
function cleanTrack(points, length = FULL_M) {
  const slots = new Map();
  for (const point of points || []) {
    if (point.x < -1.5 || point.x > length + 1.5 || point.y < -1.5 || point.y > 16.5) continue;
    const slot = Math.round(point.t * 5);
    if (!slots.has(slot)) slots.set(slot, []);
    slots.get(slot).push(point);
  }
  const mid = (values) => values.sort((first, second) => first - second)[values.length >> 1];
  const obs = [...slots].sort((first, second) => first[0] - second[0])
    .map(([slot, ps]) => ({ t: slot / 5, x: mid(ps.map((point) => point.x)), y: mid(ps.map((point) => point.y)) }));
  if (obs.length < 2) return [];
  const best = [], back = [], fresh = [];
  obs.forEach((point, index) => {
    best[index] = 1; back[index] = -1; fresh[index] = true;
    for (let earlier = 0; earlier < index; earlier++) {                        // a jump costs as much as 5 positions
      if (best[earlier] - 4 > best[index]) { best[index] = best[earlier] - 4; back[index] = earlier; }
    }
    for (let earlier = index - 1; earlier >= 0 && point.t - obs[earlier].t <= 4; earlier--) {
      const dt = point.t - obs[earlier].t, distance = Math.hypot(point.x - obs[earlier].x, point.y - obs[earlier].y);
      const pull = distance / (0.35 + 4 * dt);
      if (distance > 0.8 + 7 * dt) continue;
      const score = best[earlier] + 1 - 0.9 * pull * pull - 0.15 * (dt - 0.2);
      if (score > best[index]) { best[index] = score; back[index] = earlier; fresh[index] = false; }
    }
  });
  let last = best.indexOf(Math.max(...best));
  const chains = [[]];
  for (; last >= 0; last = back[last]) {
    chains[0].unshift(obs[last]);
    if (fresh[last] && back[last] >= 0) chains.unshift([]);
  }
  return chains.filter((chain) => chain.length > 2).map((chain) => smoothStretch(chain, length));
}

function smoothStretch(chain, length) {
  // smooth on an even 0.1 s grid; where nothing was seen, less weight
  const out = [], start = chain[0].t, end = chain[chain.length - 1].t;
  for (let timeS = start; timeS <= end + 1e-6; timeS += 0.1) {
    let weight = 0, sumX = 0, sumY = 0;
    for (const point of chain) {
      if (Math.abs(point.t - timeS) > 1.8) continue;
      const gain = Math.exp(-(((point.t - timeS) / 0.6) ** 2) / 2);
      weight += gain; sumX += gain * point.x; sumY += gain * point.y;
    }
    const spot = weight > 0.05 ? { x: sumX / weight, y: sumY / weight } : samplePath(chain, timeS);
    out.push({ t: timeS, x: Math.min(Math.max(spot.x, -OUT_M), length + OUT_M), y: Math.min(Math.max(spot.y, -OUT_M), 15 + OUT_M) });
  }
  out.seen = chain.map((point) => point.t);
  return out;
}

// Whoever throws the ball in stands outside the line. The step over it is short and
// the tracked feet are a little off, so it hardly shows: move the player clearly
// outside while they stand there, and let them walk in from there.
const THROW_IN = { before: 6, after: 3, line: 2, far: 3, hidden: 3, step: 1 };      // seconds, seconds, metres, metres, seconds, seconds
function throwIns(play, player) {
  return (play.events || state.result?.events || []).filter((event) => event.type === "inbound" && event.track_id != null
    && event.track_id === player.track_id && event.t > play.start_t - THROW_IN.after && event.t < play.end_t + THROW_IN.before);
}
function outsideAtThrowIn(points, times, length) {
  const sides = [(point) => point.x, (point) => length - point.x, (point) => point.y, (point) => 15 - point.y];
  const moved = (point, side, by) => ({ ...point, x: point.x + (side === sides[0] ? -by : side === sides[1] ? by : 0), y: point.y + (side === sides[2] ? -by : side === sides[3] ? by : 0) });
  let out = points;
  for (const time of times) {
    let at = null, side = null, least = THROW_IN.line;       // the moment closest to (or furthest over) a line
    for (const point of points) {
      if (point.t < time - THROW_IN.before || point.t > time + THROW_IN.after) continue;
      for (const inside of sides) if (inside(point) < least) { least = inside(point); at = point; side = inside; }
    }
    if (!at) continue;                                       // never seen near a line: leave them where they were seen
    // by the rules they stand outside until the ball has left their hands
    let from = Math.min(at.t, time), to = Math.max(at.t, time);
    if (points.some((point) => point.t >= from && point.t <= to && side(point) > THROW_IN.far)) from = to = at.t;
    // hidden for a moment while they wait: they are still there
    const held = points.filter((point) => point.t >= from - 0.02 && point.t <= to + 0.02), extra = [];
    held.concat({ ...held[held.length - 1], t: to }).forEach((point, index, all) => {
      const last = all[index - 1];
      if (!last || point.t - last.t <= UNSEEN_S || point.t - last.t > THROW_IN.hidden) return;
      for (let timeS = last.t + 0.1; timeS < point.t; timeS += 0.1) {
        const share = (timeS - last.t) / (point.t - last.t);
        extra.push({ t: timeS, x: last.x + (point.x - last.x) * share, y: last.y + (point.y - last.y) * share });
      }
    });
    const all = extra.length ? [...out, ...extra].sort((one, two) => one.t - two.t) : out;
    out = all.map((point) => {
      const away = Math.max(from - point.t, point.t - to, 0) / THROW_IN.step;
      if (away >= 1 || side(point) < -OUT_M) return point;
      const share = 1 - away * away * (3 - 2 * away);
      return moved(point, side, share * (side(point) + OUT_M));
    });
  }
  return out;
}

// The stretch that covers most of this step, if it covers enough to be believed.
function boardPath(stretches, start, end) {
  let best = null, most = 0;
  for (const stretch of stretches) {
    const share = stretch.seen.filter((seenAt) => seenAt >= start - 0.1 && seenAt <= end + 0.1).length;
    if (share > most) { most = share; best = stretch; }
  }
  if (!best || most < Math.min(3, (end - start) * 2)) return [];
  const steps = Math.max(1, Math.round((end - start) / 0.1));
  return Array.from({ length: steps + 1 }, (_, index) => {
    const timeS = start + ((end - start) * index) / steps;
    return { ...samplePath(best, timeS), t: timeS };
  });
}

// Keep the bends that matter and draw a smooth curve through them.
function simpleCurve(pts, slack) {
  const keep = new Set([0, pts.length - 1]);
  const split = (from, to) => {
    let far = 0, at = -1;
    const [ax, ay] = pts[from], [bx, by] = pts[to], len2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9;
    for (let middle = from + 1; middle < to; middle++) {
      const along = Math.min(1, Math.max(0, ((pts[middle][0] - ax) * (bx - ax) + (pts[middle][1] - ay) * (by - ay)) / len2));
      const distance = Math.hypot(pts[middle][0] - ax - along * (bx - ax), pts[middle][1] - ay - along * (by - ay));
      if (distance > far) { far = distance; at = middle; }
    }
    if (far > slack) { keep.add(at); split(from, at); split(at, to); }
  };
  split(0, pts.length - 1);
  const corners = [...keep].sort((first, second) => first - second).map((index) => pts[index]);
  if (corners.length < 3) return Array.from({ length: 15 }, (_, index) => [0, 1].map((axis) => corners[0][axis] + ((corners[corners.length - 1][axis] - corners[0][axis]) * index) / 14));
  const out = [];
  for (let index = 0; index < corners.length - 1; index++) {               // Catmull-Rom, spaced by distance: no overshoot
    const p0 = corners[Math.max(index - 1, 0)], p1 = corners[index], p2 = corners[index + 1], p3 = corners[Math.min(index + 2, corners.length - 1)];
    const spacing = (first, second) => Math.sqrt(Math.hypot(first[0] - second[0], first[1] - second[1])) || 1e-3;
    const t1 = spacing(p0, p1), t2 = t1 + spacing(p1, p2), t3 = t2 + spacing(p2, p3);
    const lerp = (first, second, ta, tb, at) => [0, 1].map((axis) => first[axis] + ((second[axis] - first[axis]) * (at - ta)) / (tb - ta));
    for (let step = 0; step < 14; step++) {
      const at = t1 + ((t2 - t1) * step) / 14;
      const a1 = lerp(p0, p1, 0, t1, at), a2 = lerp(p1, p2, t1, t2, at), a3 = lerp(p2, p3, t2, t3, at);
      out.push(lerp(lerp(a1, a2, 0, t2, at), lerp(a2, a3, t1, t3, at), t1, t2, at));
    }
  }
  out.push(corners[corners.length - 1]);
  return out;
}

const pathLength = (path) => path.reduce((sum, point, index) => (index ? sum + Math.hypot(point.x - path[index - 1].x, point.y - path[index - 1].y) : 0), 0);
const speedAt = (path, index) => {
  const before = path[Math.max(0, index - 3)], after = path[Math.min(path.length - 1, index + 3)];
  return Math.hypot(after.x - before.x, after.y - before.y) / Math.max(after.t - before.t, 0.1);
};

function boardSteps(play) {
  const team = play.team_in_possession;
  const events = (play.events || state.result?.events || []).filter((event) => event.t >= play.start_t - 0.1 && event.t <= play.end_t + 0.1);
  const passes = (play.passes || []).filter((passed) => passed.team === team).map((passed) => {
    const event = events.find((other) => other.type === "pass" && Math.abs(other.t - passed.t) < 0.05);
    const to = event && /to track (\d+)/.exec(event.detail || "");
    return { t: passed.t, from: event?.track_id ?? null, to: to ? Number(to[1]) : null, pass: true };
  });
  const shots = (play.shots || []).filter((attempt) => attempt.team === team).map((attempt) => {
    const event = events.find((other) => /^(shot|free_throw)/.test(other.type) && Math.abs(other.t - attempt.t) < 0.05);
    return { t: attempt.t, from: event?.track_id ?? null, to: null, shot: attempt };
  });
  // every pass and every shot ends a step: a play can hold a miss, a rebound and another shot
  const moments = [...passes, ...shots].sort((one, other) => one.t - other.t);
  const cuts = [play.start_t, ...moments.map((moment) => moment.t)];
  if (!moments.length || !moments[moments.length - 1].shot) cuts.push(play.end_t);
  const held = play.holders;                              // who was really seen with the ball
  const steps = [];
  for (let position = 0; position + 1 < cuts.length; position++) {
    const start = cuts[position], stop = cuts[position + 1];
    if (stop - start < 0.2) continue;
    const next = moments[position] || null;                       // the pass or shot that ends this step
    const pass = next?.pass ? next : null, shot = next?.shot || null;
    const got = moments[position - 1]?.to ?? null;                // caught the last pass
    const gives = next?.from ?? null;                             // passes or shoots next
    if (held) {
      // a new step whenever somebody else has it; nobody seen with it: nobody dribbles
      const spells = [];
      const add = (from, to, holder) => {
        const last = spells[spells.length - 1];
        if (last && (last.holder === holder || from - last.a < 0.5)) {
          if (to - from > last.b - last.a) last.holder = holder;   // a short touch joins the longer hold
          last.b = to;
        }
        else spells.push({ a: last ? last.b : start, b: to, holder });
      };
      let now = start;
      for (const hold of held) {
        // while the ball flies to the rim, and just before, it was the shooter's
        const limit = shot && gives != null && hold.track_id !== gives ? stop - 1.7 : stop;
        const from = Math.max(hold.t, start), to = Math.min(hold.t_end, limit);
        if (to - from < 0.2) continue;
        if (from - now > 1.5) add(now, from, now === start ? got : null);
        add(from, to, hold.track_id);
        now = to;
      }
      const lead = Math.max(now, stop - (shot ? 3.2 : 2));     // passer or shooter had it just before; a shot also flies
      if (lead - now > 1.5) add(now, lead, now === start ? got : null);
      if (gives != null) add(lead, stop, gives);
      if (!spells.length) add(start, stop, got);
      spells[spells.length - 1].b = stop;
      spells.forEach((spell, mark) => {
        const parts = Math.ceil((spell.b - spell.a) / BOARD.stepS);
        for (let index = 0; index < parts; index++) {
          const end = mark + 1 === spells.length && index + 1 === parts;
          steps.push({ a: spell.a + ((spell.b - spell.a) * index) / parts, b: spell.a + ((spell.b - spell.a) * (index + 1)) / parts, holder: spell.holder,
            pass: end ? pass : null, shot: end ? shot : null });
        }
      });
      continue;
    }
    const parts = Math.ceil((stop - start) / BOARD.stepS);
    for (let index = 0; index < parts; index++) {
      const end = index + 1 === parts;
      steps.push({ a: start + ((stop - start) * index) / parts, b: start + ((stop - start) * (index + 1)) / parts, holder: (end ? gives ?? got : got ?? gives),
        pass: end ? pass : null, shot: end ? shot : null });
    }
  }
  return steps;
}

// Who stood still beside a defender while a team mate ran past: {track: index in path}
function boardScreens(attack, defence, holder) {
  const found = new Map();
  for (const screener of attack) {
    if (screener.id === holder) continue;
    let run = 0;
    for (let index = 3; index < screener.path.length - 1; index++) {
      const near = (mate) => mate.path[index] && Math.hypot(mate.path[index].x - screener.path[index].x, mate.path[index].y - screener.path[index].y) < BOARD.near;
      const set = speedAt(screener.path, index) < 0.8 && defence.some(near)
        && attack.some((mate) => mate !== screener && near(mate) && speedAt(mate.path, index) > 1.5);
      run = set ? run + 1 : 0;
      if (run === 3) { found.set(screener.id, index); break; }
    }
  }
  return found;
}

// The quarter's own Playbook tab; the page "Playbook" brings a board of its own (play_viewer.js).
const mainBoard = { id: "ah", step: $("#boardStep"), prev: $("#boardPrev"), next: $("#boardNext"), svg: $("#courtSvg"), playing: () => state.playing };
function stepAt(play, timeS) {
  const steps = play.board || (play.board = boardSteps(play)), index = steps.findIndex((step) => timeS < step.b - 1e-3);
  return index < 0 ? steps.length - 1 : index;
}
function drawBoard(play, timeS, toX, toY, on = mainBoard) {
  const stepIndex = stepAt(play, timeS), steps = play.board;
  on.step.textContent = steps.length ? `${stepIndex + 1} / ${steps.length}` : "-";
  on.prev.disabled = stepIndex <= 0;
  on.next.disabled = stepIndex < 0 || stepIndex >= steps.length - 1;
  if (stepIndex < 0) return "";
  const step = steps[stepIndex], team = play.team_in_possession;
  const tracks = play.tracks || (play.tracks = new Map((play.players || []).map((player) => {
    const times = throwIns(play, player).map((event) => event.t);
    return [player, cleanTrack(player.points, play.court_length).map((stretch) => Object.assign(outsideAtThrowIn(stretch, times, play.court_length || FULL_M), { seen: stretch.seen }))];
  })));
  const flight = 1.2;                                   // a shot leaves the hands about this long before the rim
  const all = (play.players || []).map((player) => {
    let end = step.b;
    if (player.track_id === step.holder && step.shot) end = Math.max(step.a + 0.1, step.b - flight);
    if (player.track_id === step.holder && step.pass) end = Math.max(step.a + 0.1, step.b - 0.5);
    return { id: player.track_id, p: player, attack: player.team === team, path: boardPath(tracks.get(player), step.a, end) };
  }).filter((other) => other.path.length);
  const attack = all.filter((other) => other.attack), defence = all.filter((other) => !other.attack);
  const screens = document.body.classList.contains("shared") ? new Map() : boardScreens(attack, defence, step.holder);   // a guess
  const px = (spot) => [toX(spot.x), toY(spot.y)];
  const line = (pts) => pts.map(([left, top], index) => `${index ? "L" : "M"} ${left.toFixed(1)} ${top.toFixed(1)}`).join(" ");
  const heads = {}, parts = [];
  const head = (colour) => { heads[colour] = `${on.id}${colour.slice(1)}`; return `url(#${heads[colour]})`; };
  const stroke = (shape, colour, extra = "") => parts.push(`<path d="${shape}" fill="none" stroke="${colour}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`);
  // start a line outside the player's own circle
  const leave = (pts, radius = 15) => {
    const index = pts.findIndex(([left, top]) => Math.hypot(left - pts[0][0], top - pts[0][1]) > radius);
    return index < 0 ? [] : pts.slice(index);
  };
  const squiggle = (pts) => {
    const cum = [0];
    pts.slice(1).forEach((spot, index) => cum.push(cum[index] + Math.hypot(spot[0] - pts[index][0], spot[1] - pts[index][1])));
    const total = cum[cum.length - 1], waves = Math.max(1, Math.round((total - 18) / 20)), out = [];
    for (let along = 0, corner = 0; along <= total; along += 2) {
      while (corner < pts.length - 2 && cum[corner + 1] < along) corner++;
      const share = (along - cum[corner]) / (cum[corner + 1] - cum[corner] || 1);
      const dx = pts[corner + 1][0] - pts[corner][0], dy = pts[corner + 1][1] - pts[corner][1], len = Math.hypot(dx, dy) || 1;
      const off = along < total - 18 ? 6.5 * Math.sin((along / Math.max(total - 18, 1)) * waves * 2 * Math.PI) : 0;
      out.push([pts[corner][0] + dx * share - (dy / len) * off, pts[corner][1] + dy * share + (dx / len) * off]);
    }
    return out;
  };

  for (const other of attack) {
    const colour = TEAM_COLOR[other.p.team] || "#90a4ae";
    const stop = screens.has(other.id) ? other.path.slice(0, screens.get(other.id) + 1) : other.path;
    const pts = simpleCurve(stop.map(px), Math.max(26, 4 * pathLength(stop))), firstSpot = stop[0], lastSpot = stop[stop.length - 1];
    const moved = Math.hypot(lastSpot.x - firstSpot.x, lastSpot.y - firstSpot.y);
    other.end = lastSpot;
    if (other.id === step.holder) {
      const way = pathLength(stop) > BOARD.dribbleM && moved > 1 ? leave(pts) : [];
      const over = [firstSpot, lastSpot].some((spot) => spot.x < 0 || spot.y < 0 || spot.x > (play.court_length || FULL_M) || spot.y > 15);
      if (way.length > 1) {                               // nobody dribbles over a line: carried out, or walking in
        stroke(line(over ? way : squiggle(way)), colour, `marker-end="${head(colour)}" data-move="${over ? "cut" : "dribble"}"`);
      }
    } else if (screens.has(other.id)) {
      const way = moved > 0.6 ? leave(pts) : [];
      const tip = pts[pts.length - 1];
      const from = way.length > 1 ? way[Math.max(0, way.length - 6)] : pts[0];
      let dx = tip[0] - from[0], dy = tip[1] - from[1], len = Math.hypot(dx, dy);
      if (len < 1) { dx = 0; dy = -1; len = 1; }
      const at = way.length > 1 ? tip : [tip[0] + (dx / len) * 17, tip[1] + (dy / len) * 17];
      const nx = (-dy / len) * 11, ny = (dx / len) * 11;
      if (way.length > 1) stroke(line(way), colour);
      stroke(line([[at[0] - nx, at[1] - ny], [at[0] + nx, at[1] + ny]]), colour, 'data-move="screen"');
    } else if (moved > BOARD.moveM) {
      const way = leave(pts);
      if (way.length > 1) stroke(line(way), colour, `marker-end="${head(colour)}" data-move="cut"`);
    }
  }
  const spotOf = (id) => { const other = attack.find((mate) => mate.id === id); return other?.end || other?.path[other.path.length - 1]; };
  const reach = (from, to, colour, dash, kind, gap) => {
    const [ax, ay] = px(from), [bx, by] = px(to), len = Math.hypot(bx - ax, by - ay);
    if (len < gap * 2 + 6) return;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    stroke(line([[ax + ux * gap, ay + uy * gap], [bx - ux * gap, by - uy * gap]]), colour, `stroke-dasharray="${dash}" marker-end="${head(colour)}" data-move="${kind}"`);
  };
  if (step.pass) {
    const raw = play.passes.find((passed) => passed.t === step.pass.t);
    reach(spotOf(step.pass.from) || { x: raw.from_xy[0], y: raw.from_xy[1] },
      spotOf(step.pass.to) || { x: raw.to_xy[0], y: raw.to_xy[1] }, "#e9f2ee", "10 8", "pass", 10);
  }
  if (step.shot) {
    const colour = step.shot.made ? "#5ddc8b" : "#ff6b6b", [hx, hy] = step.shot.to_xy;
    reach({ x: step.shot.from_xy[0], y: step.shot.from_xy[1] }, { x: hx, y: hy }, colour, "2 7", "shot", 12);
    const left = toX(hx) > 600;
    parts.push(`<text x="${(toX(hx) + (left ? -14 : 14)).toFixed(1)}" y="${(toY(hy) - 16).toFixed(1)}" text-anchor="${left ? "end" : "start"}" fill="${colour}" font-size="13" font-weight="700">${step.shot.made ? "IN" : "OUT"} ${escapeHtml(step.shot.shot_type)}</text>`);
  }
  // players where the step begins, faint once they are on their way
  const moving = on.playing() || timeS > step.a + 0.15, size = Math.min(1.8, markSize(on.svg));
  for (const other of all) {
    const colour = TEAM_COLOR[other.p.team] || "#90a4ae", [left, top] = px(other.path[0]);
    const label = escapeHtml(String(other.p.jersey_number ?? ""));
    parts.push(other.attack
      ? `<g transform="translate(${left.toFixed(1)},${top.toFixed(1)}) scale(${size})" opacity="${moving ? 0.45 : 1}"><circle r="13" fill="#0c1d14" stroke="${colour}" stroke-width="2.6"/>
          <text y="4.5" text-anchor="middle" fill="${colour}" font-size="12.5" font-weight="700">${label}</text>
          ${other.id === step.holder ? '<circle cx="12" cy="-11" r="5" fill="#ffb454" stroke="#3a2408" stroke-width="1.2"/>' : ""}</g>`
      : `<g transform="translate(${left.toFixed(1)},${top.toFixed(1)}) scale(${size})" opacity="${moving ? 0.3 : 0.55}"><path d="M -6 -6 L 6 6 M 6 -6 L -6 6" stroke="${colour}" stroke-width="2.8" stroke-linecap="round"/>
          <text x="9" y="4" fill="${colour}" font-size="10">${label}</text></g>`);
  }
  if (moving) {                                          // where everybody is right now
    for (const other of all) {
      const colour = TEAM_COLOR[other.p.team] || "#90a4ae", [left, top] = px(samplePath(other.path, timeS));
      parts.push(`<g data-now="${escapeHtml(other.p.team)}" transform="translate(${left.toFixed(1)},${top.toFixed(1)}) scale(${size})"><circle r="${other.attack ? 12 : 9}" fill="${TEAM_FILL[other.p.team] || colour}" stroke="${TEAM_FILL[other.p.team] === colour ? "#0c1d14" : colour}" stroke-width="1.5" opacity="${other.attack ? 1 : 0.7}"/>
        <text y="4" text-anchor="middle" fill="${TEAM_INK[other.p.team] || "#0c1d14"}" font-size="${other.attack ? 12 : 10}" font-weight="700">${escapeHtml(String(other.p.jersey_number ?? ""))}</text></g>`);
    }
    const ball = samplePath(play.ball, timeS);
    if (ball) parts.push(`<circle cx="${toX(ball.x).toFixed(1)}" cy="${toY(ball.y).toFixed(1)}" r="5" fill="#ffb454" stroke="#3a2408" stroke-width="1.2"/>`);
  }
  return `<defs>${Object.entries(heads).map(([colour, id]) => `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerUnits="userSpaceOnUse" markerWidth="13" markerHeight="13" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="${colour}"/></marker>`).join("")}</defs>${parts.join("")}`;
}

function stepBoard(by) {
  const play = state.selectedPlay;
  if (!play?.board?.length) return;
  let stepIndex = play.board.findIndex((step) => state.t < step.b - 1e-3);
  if (stepIndex < 0) stepIndex = play.board.length - 1;
  stepIndex = Math.min(Math.max(stepIndex + by, 0), play.board.length - 1);
  state.playing = false;
  $("#playBtn").textContent = "▶ 재생";
  state.t = play.board[stepIndex].a;
  renderPlayFrame(state.t);
}

// where everybody is drawn: as seen, but outside the line for their own throw-in
function shownPoints(play) {
  return play.shown || (play.shown = new Map((play.players || []).map((player) => [player,
    outsideAtThrowIn(player.points || [], throwIns(play, player).map((event) => event.t), play.court_length || FULL_M)])));
}
window.courtDraw = { JERSEYS, paintTeams, FULL_M, courtBox, courtShape, courtX, courtLines, toTrueCourt, shownPoints, placeAt, stepAt, drawBoard };      // court_view.js

// the whole court fits on a phone: there its players are drawn larger, so that the numbers can be read
const markSize = (svg = $("#courtSvg")) => {
  const width = svg.clientWidth;
  return width && width < 500 ? Math.min(2.6, 880 / width) : 1;
};
function renderPlayFrame(timeS) {
  const play = state.selectedPlay;
  if (!play) return;
  const scale = 40, PAD = 40;
  const toX = courtX(play.court_length || FULL_M);
  const toY = (metres) => (15 - metres) * scale + PAD;
  const layer = $("#playLayer");
  if (!layer) return;
  syncPlayVideo();
  const board = $("#boardToggle").checked;
  $("#boardBar").classList.toggle("hidden", !board);
  $("#trailToggle").closest("label").classList.toggle("hidden", board);
  if (board) {
    layer.innerHTML = drawBoard(play, timeS, toX, toY);
    $("#playClock").textContent = `${(timeS - play.start_t).toFixed(1)}s / ${(play.end_t - play.start_t).toFixed(1)}s`;
    $("#playScrub").value = timeS;
    return;
  }
  const parts = [];
  const showTrail = $("#trailToggle").checked;
  const trailWindow = 1.4;

  // player paths + trails
  const shown = shownPoints(play), size = markSize();
  (play.players || []).forEach((player) => {
    const points = shown.get(player);
    const pos = placeAt(points, timeS);
    if (!pos) return;
    const colour = TEAM_COLOR[player.team] || "#90a4ae";
    if (showTrail) {
      const trail = points.filter((point) => point.t >= timeS - trailWindow && point.t <= timeS);
      if (trail.length > 1) {
        const trailPath = trail.map((point, index) => `${index && point.t - trail[index - 1].t <= UNSEEN_S ? "L" : "M"} ${toX(point.x).toFixed(1)} ${toY(point.y).toFixed(1)}`).join(" ");
        parts.push(`<path d="${trailPath}" fill="none" stroke="${colour}" stroke-width="2.4" opacity="0.32" stroke-linecap="round"/>`);
      }
    }
    const label = player.jersey_number != null ? player.jersey_number : (player.name || "").slice(0, 2);
    const faint = pos.guess ? ' data-unseen opacity="0.3"' : "";
    if (player.team === "home") {
      parts.push(`<g${faint} transform="translate(${toX(pos.x).toFixed(1)},${toY(pos.y).toFixed(1)}) scale(${size})">
        <circle r="13" fill="${colour}" opacity="0.14"/>
        <path d="M -7 -7 L 7 7 M 7 -7 L -7 7" stroke="${colour}" stroke-width="3.4" stroke-linecap="round"/>
        <text x="11" y="5" fill="${colour}" font-size="11" font-weight="700">${escapeHtml(String(label))}</text></g>`);
    } else {
      parts.push(`<g${faint} transform="translate(${toX(pos.x).toFixed(1)},${toY(pos.y).toFixed(1)}) scale(${size})">
        <circle r="9" fill="none" stroke="${colour}" stroke-width="3.2"/>
        <text x="13" y="5" fill="${colour}" font-size="11" font-weight="700">${escapeHtml(String(label))}</text></g>`);
    }
  });

  // ball
  const ball = samplePath(play.ball, timeS);
  if (ball) {
    parts.push(`<circle cx="${toX(ball.x).toFixed(1)}" cy="${toY(ball.y).toFixed(1)}" r="${5.5 * Math.min(size, 1.8)}" fill="#ffb454" stroke="#3a2408" stroke-width="1.4"/>`);
  }

  // passes: dashed arrow visible around the pass moment
  (play.passes || []).forEach((pass) => {
    if (timeS < pass.t - 0.1 || timeS > pass.t + 1.1) return;
    const [ax, ay] = pass.from_xy, [bx, by] = pass.to_xy;
    parts.push(`<line x1="${toX(ax).toFixed(1)}" y1="${toY(ay).toFixed(1)}" x2="${toX(bx).toFixed(1)}" y2="${toY(by).toFixed(1)}"
      stroke="#e9f2ee" stroke-width="2" stroke-dasharray="7 6" opacity="0.95" marker-end="url(#arrowPass)"/>`);
  });

  // shots
  (play.shots || []).forEach((shot) => {
    if (timeS < shot.t - 0.3 || timeS > shot.t + 1.4) return;
    const [ax, ay] = shot.from_xy, [bx, by] = shot.to_xy;
    const colour = shot.made ? "#5ddc8b" : "#ff6b6b";
    parts.push(`<line x1="${toX(ax).toFixed(1)}" y1="${toY(ay).toFixed(1)}" x2="${toX(bx).toFixed(1)}" y2="${toY(by).toFixed(1)}"
      stroke="${colour}" stroke-width="2.6" stroke-dasharray="4 5" opacity="0.9"/>`);
    parts.push(`<text x="${(toX(bx) + 8).toFixed(1)}" y="${(toY(by) - 8).toFixed(1)}" fill="${colour}" font-size="11" font-weight="700">
      ${shot.made ? "IN" : "OUT"} ${shot.shot_type}</text>`);
  });

  layer.innerHTML = `
    <defs>
      <marker id="arrowPass" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#e9f2ee"/>
      </marker>
    </defs>` + parts.join("");

  $("#playClock").textContent = `${(timeS - play.start_t).toFixed(1)}s / ${(play.end_t - play.start_t).toFixed(1)}s`;
  $("#playScrub").value = timeS;
}

async function savePlay() {
  if (!state.selectedPlay) return toast("플레이를 먼저 선택하세요", "error");
  const name = $("#playName").value.trim();
  if (!name) return toast("플레이 이름을 입력하세요", "error");
  try {
    await api(`/api/jobs/${state.jobId}/plays/${state.selectedPlay.id}/save`, {
      method: "POST",
      body: JSON.stringify({ play_name: name, tags: [] }),
    });
    state.playbook = await api("/api/playbook");
    state.selectedPlay.play_name = name;
    renderLibrary();
    renderPlays();
    toast("플레이북에 저장했습니다", "ok");
  } catch (err) { toast(`저장 실패: ${err.message}`, "error"); }
}

async function loadPlaybook() {
  try {
    state.playbook = await api("/api/playbook");
    renderLibrary();
  } catch (err) { toast(`플레이북을 불러오지 못했습니다: ${err.message}`, "error"); }
}

function renderLibrary() {
  const book = state.playbook;
  const list = $("#library");
  if (!book || !book.plays.length) {
    list.innerHTML = `<li class="muted">저장된 플레이가 없습니다</li>`;
    return;
  }
  list.innerHTML = book.plays.map((entry) => `
    <li>
      <span>${escapeHtml(entry.play_name)}
        ${(entry.tags || []).map((tg) => `<span class="tag">${eat(tg)}</span>`).join("")}
        <span class="muted">· ${outcomeText(entry.play)}</span></span>
      <span class="row tight">
        <a class="icon-btn" href="/api/playbook/${entry.id}/svg" target="_blank">SVG</a>
        <button class="icon-btn" data-lib="${entry.id}">삭제</button>
      </span>
    </li>`).join("");
  $$("[data-lib]").forEach((btn) => btn.addEventListener("click", async () => {
    await api(`/api/playbook/${btn.dataset.lib}`, { method: "DELETE" });
    state.playbook = await api("/api/playbook");
    renderLibrary();
  }));
}

/* ------------------------------------------------------------------ utils */
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function eat(value) { return escapeHtml(value); }

function setTab(name) {
  $$("#mainTabs .tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === name));
  $("#tabReview").classList.toggle("hidden", name !== "review");
  $("#tabPlaybook").classList.toggle("hidden", name !== "playbook");
  if (name === "playbook") {
    if (!state.court) loadCourt();
    if (!state.selectedPlay && state.plays.length) selectPlay(state.plays[0]);
    else if (state.selectedPlay) renderPlayFrame(state.t);
  }
  if (name !== "playbook") {
    state.playing = false;
    $("#playBtn").textContent = "▶ 재생";
    $("#playVideo").pause();
  } else if (state.selectedPlay) {
    $("#video").pause();
    renderPlayFrame(state.t);
  }
}

// keep the playbook in sync while the video plays in the review tab
document.addEventListener("DOMContentLoaded", () => {
  boot();
  loadCourt();
  $("#playTeamFilter")?.addEventListener("change", renderPlays);
  $("#playInboundFilter")?.addEventListener("change", renderPlays);
  $("#playDefenseFilter")?.addEventListener("change", renderPlays);
});
