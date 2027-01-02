/* The shared page: finished games on a plain web host, without the server.
 *
 * scripts/publish_page.py loads this before app.js. It
 *   1. unlocks the published files with the short key in the link (#key=...),
 *   2. answers app.js's questions to the server from them,
 *   3. plays the game from YouTube behind the parts of <video> that app.js uses,
 *   4. lists the games on the first page, and a game's quarters on its own page,
 *   5. sends corrections to the shared list (edit_log.js) and does everybody's
 *      corrections on the published result (edits.js), which itself never changes.
 * Players' names are only kept in this browser; nothing typed here is sent.
 * The normal app never loads it.
 */
(() => {
  const VIEW_ONLY = "공유 페이지에서는 볼 수만 있습니다", EDITS_OFF = "지금은 수정할 수 없습니다";
  const link = () => new URLSearchParams(location.hash.slice(1));
  const escape = (text) => String(text ?? "").replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

  /* ------------------------------------------------- 1. the locked files */
  const fromBase64 = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (sign) => sign.charCodeAt(0));

  // a link holds 16 characters that open the file with the key; the key itself no longer opens the page
  const secret = (async () => {
    const said = link().get("key") || "";
    if (said.length !== 16) throw new Error("no short key");
    const short = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`courtvision-viewer ${said}`));
    return fromBase64(await unlock("link.bin", short));
  })();
  secret.catch(() => {});                        // told to the visitor in start()

  async function unlock(name, opener = null) {
    const answer = await realFetch(`data/${name}`, { cache: "no-cache" });
    if (!answer.ok) throw new Error(`${answer.status}`);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    const key = await crypto.subtle.importKey("raw", opener || await secret, "AES-GCM", false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(name) }, key, bytes.slice(12));
    return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  }

  /* ------------------------------------------- 2. answers without a server */
  const realFetch = window.fetch.bind(window);
  const contents = unlock("index.bin");          // { games, clips, answers, counted, edits }
  contents.catch(() => {});                      // told to the visitor in start()
  const results = new Map();                     // the last quarters opened: some 20 MB each

  function result(id) {
    if (!results.has(id)) {
      const loading = unlock(`${id}.bin`);
      loading.catch(() => results.delete(id));
      results.set(id, loading);
      if (results.size > 2) results.delete(results.keys().next().value);
    }
    return results.get(id);
  }

  async function answerTo(path) {
    if (path === "/api/health") return { cuda_available: false, devices: [] };
    if (path === "/api/roster") return { team: "", players: [] };
    if (path === "/api/playbook") return { team: "", plays: [] };
    const { answers, clips } = await contents;
    const [, id, what] = path.match(/^\/api\/jobs\/(\w+)\/([\w/.]+)$/) || [];
    if (what === "result" && clips[id]) return shownResult(id);
    if (what?.startsWith("stats") && answers[`/api/jobs/${id}`]) {
      const box = clips[id] ? CourtEdits.boxScore(await counted(id)) : (await wholeGame(id)).box;
      return what.endsWith(".csv") ? CourtEdits.csv(box) : box;
    }
    if (what === "sections" && answers[path]) return sections(id, answers[path]);
    if (what === "moments" && answers[`/api/jobs/${id}`]) {
      const ids = quartersOf(gameOf(await contents, id)), quarters = await Promise.all(ids.map(counted)), turned = CourtEdits.turned(quarters);
      return { quarters: quarters.map(({ events, tracks }, at) => ({ id: ids[at], turned: turned[at], events, tracks })) };
    }
    if (what === "progress" && answers[`/api/jobs/${id}`]) return { id, status: "completed", stage: "done", progress: 100, message: "", gpus: [] };
    if (what === "lineups") return { lineups: [], suggested: [] };
    return answers[path];
  }

  window.fetch = async (path, options = {}) => {
    if (typeof path !== "string" || !path.startsWith("/api/")) return realFetch(path, options);
    const reply = (body, status) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if ((options.method || "GET") !== "GET") {
      try {
        return reply(await change(options.method, path, JSON.parse(options.body || "{}")), 200);
      } catch (error) { return reply({ detail: error.message }, 409); }
    }
    try {
      const body = await answerTo(path.split("?")[0]);
      return body === undefined ? reply({ detail: "not found" }, 404) : reply(body, 200);
    } catch (_) {
      return reply({ detail: "파일을 불러오지 못했습니다. 페이지를 새로 고쳐 보세요" }, 503);
    }
  };

  // CSV and JSON buttons are plain links to the server: hand out a file instead
  document.addEventListener("click", async (event) => {
    const anchor = event.target.closest?.('a[href^="/api/"]');
    if (!anchor) return;
    event.preventDefault();
    const path = anchor.getAttribute("href"), body = await answerTo(path);
    if (body === undefined) return;
    const text = typeof body === "string" ? body : JSON.stringify(body, null, 2);
    const file = Object.assign(document.createElement("a"), { download: path.split("/").slice(-3).join("-"), href: URL.createObjectURL(new Blob([text])) });
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href), 10000);
  }, true);

  /* ------------------------------------------------------- corrections */
  let log = null, signIn = null, memory = new Map();            // memory: answers worked out since the last change
  const remembered = (key, work) => { if (!memory.has(key)) memory.set(key, work()); return memory.get(key); };
  const read = async () => remembered("read", async () => log.read((await contents).edits.decided));

  const gameOf = ({ games }, id) => games.find((game) => game.id === id || game.quarters.some((quarter) => quarter.id === id));
  const quartersOf = (game) => (game.quarters.length ? game.quarters.map((quarter) => quarter.id).filter(Boolean) : [game.id]);
  const fpsOf = ({ answers }, id) => answers[`/api/jobs/${id}`].job.fps || 30;

  // the corrections that belong on a quarter as it was published, in their order
  async function editsOf(id) {
    if (!log) return [];
    const { counted: published, edits: { applied } } = await contents, { edits, state } = await read();
    return edits.filter((edit) => edit.quarter === id && edit.made === published[id].generated_at && !applied.includes(edit.id))
      .map((edit) => ({ ...edit, state: state.get(edit.id) }));
  }
  const active = (edits) => edits.filter(({ state }) => state === "open" || state === "accept");

  // names typed here: by side and shirt number for all quarters of a game, else for one row of a quarter
  const names = {
    of(game) { try { return JSON.parse(localStorage.getItem(`cv-names-${game}`)) || {}; } catch (_) { return {}; } },
    key: (id, turned, track) => (track.jersey_number == null ? `${id}:${track.track_id}`
      : `${turned ? { home: "away", away: "home" }[track.team] : track.team}:${track.jersey_number}`),
  };
  async function naming(id) {
    const all = await contents, game = gameOf(all, id), ids = quartersOf(game), known = names.of(game.id);
    const turned = CourtEdits.turned(ids.map((quarter) => all.counted[quarter]))[ids.indexOf(id)];
    return { game: game.id, known, key: (track) => names.key(id, turned, track), nameOf: (track) => known[names.key(id, turned, track)] };
  }

  // events, players and score of a quarter; without the plays, which are large
  const counted = (id) => remembered(`counted ${id}`, async () => {
    const all = await contents, { nameOf } = await naming(id);
    return CourtEdits.named(CourtEdits.replay(all.counted[id], active(await editsOf(id)), fpsOf(all, id)).result, nameOf);
  });

  const shown = new Map();                       // quarter -> the corrections the page was last given
  const mark = (edits) => edits.map(({ id, state }) => `${id} ${state}`).join();
  async function shownResult(id) {
    const base = await result(id), edits = await editsOf(id), { nameOf } = await naming(id);
    shown.set(id, mark(edits));
    const { result: done } = CourtEdits.replay(base, active(edits), fpsOf(await contents, id));
    const open = edits.filter(({ state }) => state === "open").map((edit) => [edit.id, edit.target]).flat();
    for (const row of [...done.events, ...done.plays]) if (open.includes(row.id) || open.includes(row.id?.split("-")[0])) row.review = "open";
    return CourtEdits.named(done, nameOf);
  }

  const wholeGame = (id) => remembered(`game ${id}`, async () => {
    const game = gameOf(await contents, id);
    return CourtEdits.game(id, await Promise.all(quartersOf(game).map(counted)));
  });

  async function sections(id, published) {
    const { points, names: teams } = await wholeGame(id), ids = quartersOf(gameOf(await contents, id));
    const now = await Promise.all(ids.map(async (quarter) => mark(active(await editsOf(quarter)))));
    const shift = (time) => time + (published.offset || 0);        // the game's place in the YouTube video
    return { ...published, teams, sections: published.sections.map((row) => {
      const at = ids.indexOf(row.job?.id);
      const section = { ...row, start: shift(row.start), end: shift(row.end), cuts: (row.cuts || []).map((cut) => cut.map(shift)) };
      return at < 0 ? section : { ...section, job: { ...section.job, points: points[at], edits: `${now[at]} ${JSON.stringify(names.of(id))}` } };
    }) };
  }

  const visitor = () => {
    if (signIn?.code) return signIn.code;
    let code = null;
    try { code = localStorage.getItem("cv-visitor"); } catch (_) { /* asked again next time */ }
    if (!/^[0-9a-f]{4}$/.test(code || "")) {
      code = Array.from(crypto.getRandomValues(new Uint8Array(2)), (value) => value.toString(16).padStart(2, "0")).join("");
      try { localStorage.setItem("cv-visitor", code); } catch (_) { /* this visit only */ }
    }
    return code;
  };

  // a correction made on this page, asked for as app.js asks the server
  async function change(method, path, body) {
    const all = await contents;
    const [, id, what, target, more] = path.match(/^\/api\/jobs\/(\w+)\/(events|plays|tracks)(?:\/([\w-]+))?(?:\/(answer|edit))?$/) || [];
    if (!all.clips[id]) throw new Error(VIEW_ONLY);
    if (what === "tracks" && method === "PATCH" && typeof body.name === "string") return typeName(id, target, body.name);
    const kind = { "POST events": target ? more === "answer" && "answer" : "add", "PATCH events": "patch", "DELETE events": "remove", "POST plays": more === "edit" && "play" }[`${method} ${what}`];
    if (!kind) throw new Error(VIEW_ONLY);
    if (log?.mode !== "edit") throw new Error(EDITS_OFF);
    const before = await counted(id);
    if (kind === "patch") {                      // only what is different, so two people can change two things
      const event = before.events.find((each) => each.id === target) || {};
      body = Object.fromEntries(Object.entries(body).filter(([key, value]) => (event[key] ?? null) !== value));
      if (!Object.keys(body).filter((key) => key !== "player_id").length) return event;
    }
    const trial = { ...CourtEdits.check({ id: `trial-${crypto.randomUUID()}`, kind, target, body }) };
    const { skipped } = CourtEdits.replay(await result(id), [...active(await editsOf(id)), trial], fpsOf(all, id));
    if (skipped.has(trial.id)) throw new Error(skipped.get(trial.id));
    const made = await log.add({ quarter: id, made: all.counted[id].generated_at, kind, target: trial.target, body: trial.body, who: visitor() });
    if (kind === "play") return { play_id: body.action === "delete" ? "" : target };
    return (await counted(id)).events.find((event) => [made, target].includes(event.id)) || {};
  }

  document.addEventListener("names-changed", () => { memory = new Map(); });     // names.js
  async function typeName(id, target, name) {
    const { game, known, key } = await naming(id), track = (await contents).counted[id].tracks.find((each) => String(each.track_id) === target);
    if (!track) throw new Error("not found");
    known[key(track)] = name.trim().slice(0, 60) || undefined;
    try { localStorage.setItem(`cv-names-${game}`, JSON.stringify(known)); } catch (_) { throw new Error("이 브라우저에서는 이름을 저장할 수 없습니다"); }
    memory = new Map();
    document.dispatchEvent(new CustomEvent("name-typed", { detail: { game, shirt: key(track), name } }));
    return { name };
  }

  async function startLog() {
    const { edits } = await contents;
    if (!edits?.url) return;
    if (edits.login) signIn = new SignIn(edits.login);
    signIn?.addEventListener("change", () => { memory = new Map(); showEdits(); showAsking(); });
    if (signIn?.before) signIn.load().catch(() => {});
    log = new EditLog(await secret, edits, signIn);
    let soon = null;
    log.addEventListener("change", () => {
      memory = new Map();
      clearTimeout(soon);
      soon = setTimeout(async () => {
        showGames();
        showEdits();
        showAsking();
        const { clips } = await contents;
        if (clips[opened] && shown.has(opened) && shown.get(opened) !== mark(await editsOf(opened))) document.dispatchEvent(new Event("result-changed"));
      }, 150);
    });
    log.addEventListener("refused", () => say("수정이 꺼져 있어 저장하지 못했습니다"));
    log.addEventListener("change", () => document.body.classList.toggle("can-edit", log.mode === "edit"));
    await log.open();
  }
  const say = (text) => document.dispatchEvent(new CustomEvent("say", { detail: text }));

  /* ------------------------------------------------- 3. YouTube as <video> */
  let youtube = null;
  const loadYoutube = () => (youtube ||= new Promise((ready, failed) => {
    window.onYouTubeIframeAPIReady = () => ready(window.YT);
    const script = Object.assign(document.createElement("script"), { src: "https://www.youtube.com/iframe_api" });
    script.onerror = () => { youtube = null; failed(new Error("YouTube")); };
    document.head.append(script);
  }));

  const PLAYING = 1, PAUSED = 2, BUFFERING = 3, CUED = 5, ENDED = 0;

  /* A quarter is made of pieces of the game: [start in the quarter, start in the
   * game, length]. app.js only knows the time in the quarter. */
  function toGame({ pieces, offset }, time) {
    const piece = pieces.findLast(([start]) => time >= start - 1e-6) || pieces[0];
    return offset + piece[1] + Math.min(Math.max(time - piece[0], 0), piece[2]);
  }

  // the time in the quarter; `jump` when the game is at something that was cut out
  function toQuarter({ pieces, offset }, gameTime) {
    const time = gameTime - offset, last = pieces.at(-1);
    for (const [start, from, length] of pieces) {
      if (time < from - 0.5) return { time: start, jump: true };
      if (time < from + length) return { time: start + Math.max(0, time - from) };
    }
    return { time: last[0] + last[2], over: true };
  }

  // the times on the page are YouTube's, also those that are typed in
  let openClip = null, allClips = {};
  contents.then(({ clips }) => { allClips = clips; }, () => {});
  const videoTime = (clip) => (time) => (clip ? toGame(clip, time) : time);
  window.courtClock = {
    shown: (time, quarter) => videoTime(quarter ? allClips[quarter] : openClip)(time),
    read(time) {                                  // null: not in this quarter
      if (!openClip) return time;
      const { pieces, offset } = openClip, last = pieces.at(-1);
      if (time < offset + pieces[0][1] - 1 || time > offset + last[1] + last[2] + 1) return null;
      return toQuarter(openClip, time).time;
    },
  };

  class YoutubeVideo extends HTMLElement {
    clip = null;            // { video, offset, pieces }
    player = null;
    at = 0;                 // the last moment asked for, or seen
    asked = null;           // a jump YouTube has not made yet: { time, since }
    wanted = false;         // app.js wants it to play
    rate = 1;
    raw = { time: 0, seen: 0 };
    started = false;

    tell(name) { this.dispatchEvent(new Event(name)); }

    toGame(time) { return toGame(this.clip, time); }
    toQuarter(gameTime) { return toQuarter(this.clip, gameTime); }

    get duration() { const last = this.clip?.pieces.at(-1); return last ? last[0] + last[2] : NaN; }
    get readyState() { return this.player ? (this.state === BUFFERING ? 1 : 4) : 0; }
    get seeking() { return !!this.asked; }
    get ended() { return !!this.clip && this.at >= this.duration - 0.05; }
    get paused() { return this.state !== PLAYING; }
    get src() { return this.path || ""; }
    set src(path) { this.path = path; this.open(path.match(/\/jobs\/(\w+)\//)?.[1]); }

    async open(id) {
      const { clips } = await contents;
      const clip = clips[id], turn = (this.turn = (this.turn || 0) + 1);
      if (!clip) return;
      this.pause();
      Object.assign(this, { clip, at: 0, asked: null, wanted: false });
      try {
        const YT = await loadYoutube();
        if (turn !== this.turn) return;
        if (!this.player) await (this.making ||= this.make(YT));
      } catch (_) { return this.sorry(); }
      if (turn !== this.turn) return;
      this.cue(this.at);
      this.tell("loadedmetadata");
    }

    make(YT) {
      return new Promise((ready) => {
        const spot = document.createElement("div");
        this.replaceChildren(spot);
        const player = new YT.Player(spot, {
          host: "https://www.youtube-nocookie.com", videoId: this.clip.video,
          playerVars: { playsinline: 1, rel: 0, controls: this.hasAttribute("controls") ? 1 : 0, disablekb: this.hasAttribute("controls") ? 0 : 1, start: Math.floor(this.toGame(0)) },
          events: {
            onReady: () => { this.player = player; ready(); },
            onStateChange: ({ data }) => this.changed(data),
            onError: () => this.sorry(),
          },
        });
      });
    }

    sorry() {
      const time = Math.floor(this.clip ? this.toGame(this.at) : 0);
      this.innerHTML = `<p class="no-video"><span>이 영상은 여기서 재생할 수 없습니다.</span> <a target="_blank" rel="noopener"
        href="https://www.youtube.com/watch?v=${escape(this.clip?.video)}&t=${time}s">YouTube</a></p>`;
      this.player = this.making = null;
    }

    // before the first play YouTube only shows a still, and a jump would start it;
    // sent a moment later, because YouTube loses a play that comes together with it
    cue(time) {
      this.started = false;
      this.state = PAUSED;
      this.at = time;
      this.cueing ||= setTimeout(() => {
        this.cueing = null;
        if (!this.started) this.player?.cueVideoById({ videoId: this.clip.video, startSeconds: this.toGame(this.at) });
      });
      setTimeout(() => this.tell("seeked"));
    }

    get currentTime() {
      if (this.asked || !this.player || this.state !== PLAYING) return this.at;
      // YouTube reports its time a few times a second: count on in between
      const now = performance.now(), time = this.player.getCurrentTime();
      if (time !== this.raw.time) this.raw = { time, seen: now };
      return this.toQuarter(this.raw.time + Math.min((now - this.raw.seen) / 1000 * this.rate, 0.5)).time;
    }

    set currentTime(time) {
      this.at = Math.min(Math.max(0, Number(time) || 0), this.duration || Infinity);
      if (!this.player || !this.clip) return;
      if (!this.started) return this.cue(this.at);
      this.asked = { time: this.at, since: performance.now() };
      this.player.seekTo(this.toGame(this.at), true);
      this.watch();
    }

    set playbackRate(rate) { this.rate = rate; this.player?.setPlaybackRate(rate); }
    get playbackRate() { return this.rate; }

    async play() {
      this.wanted = true;
      if (!this.player) return;
      if (this.started) this.player.playVideo();
      else {                                       // a play right after a cue is lost: load it instead
        this.started = this.again = true;
        this.asked = { time: this.at, since: performance.now() };
        this.player.loadVideoById({ videoId: this.clip.video, startSeconds: this.toGame(this.at) });
      }
      this.player.setPlaybackRate(this.rate);
      this.watch();
    }

    pause() {
      if (this.wanted && !this.asked) this.at = this.currentTime;
      this.wanted = false;
      if (this.started) this.player?.pauseVideo();
    }

    changed(now) {
      const before = this.state;
      if (now === CUED && this.started && this.wanted && this.again) {     // it only got ready: ask once more
        this.again = false;
        this.player.playVideo();
      }
      if (now !== PLAYING && now !== PAUSED && now !== BUFFERING && now !== ENDED) return;
      if (now !== PLAYING && before === PLAYING && !this.asked) this.at = this.toQuarter(this.player.getCurrentTime()).time;
      this.state = now;
      if ((now === PLAYING) !== (before === PLAYING)) this.tell(now === PLAYING ? "play" : "pause");
      if (now === PLAYING) {
        this.started = true;
        this.raw = { time: this.player.getCurrentTime(), seen: performance.now() };
        this.watch();
      }
      this.tell("timeupdate");
      // pressed inside YouTube's own picture: the court beside it follows
      if (!this.hasAttribute("controls") && (now === PLAYING ? !this.wanted : now === PAUSED && this.wanted && !this.asked)) {
        if (now === PLAYING) this.at = this.toQuarter(this.player.getCurrentTime()).time;
        this.tell("click");
      } else if (now === PLAYING) this.wanted = true;
      else if (now === PAUSED && !this.asked) this.wanted = false;
    }

    watch() {
      this.timer ||= setInterval(() => this.look(), 100);
    }

    look() {
      if (!this.player?.getCurrentTime) return;
      const gameTime = this.player.getCurrentTime();
      if (this.asked) {
        const there = Math.abs(gameTime - this.toGame(this.asked.time)) < 1;
        if (!there && performance.now() - this.asked.since < 4000) return;
        this.asked = null;
        this.raw = { time: gameTime, seen: performance.now() };
        this.tell("seeked");
        return;
      }
      if (this.state === PLAYING) {
        const place = this.toQuarter(gameTime);
        this.at = place.time;
        if (place.over) this.pause();
        else if (place.jump) this.currentTime = place.time;       // over a timeout that was cut out
        this.tell("timeupdate");
      } else if (this.state !== BUFFERING) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }
  }
  customElements.define("youtube-video", YoutubeVideo);

  /* ------------------------------------------------------ 4. list of games */
  let opened = null;                             // null on the first page
  const linkTo = (id) => {
    const to = link();
    to.delete("stats");
    to.delete("playbook");
    if (id) to.set("open", id); else to.delete("open");
    return `#${to}`;
  };

  const STAGES = { group: "조별 예선", regular: "정규 시즌", quarter: "8강", semi: "준결승", third: "3·4위전", final: "결승" };
  const ORDER = [undefined, ...Object.keys(STAGES)];     // the final first, like the newest day
  const cupOf = (game) => String(game.title || "").split(" · ")[0];
  const yearOf = ({ date }) => String(date || "").match(/^(\d{4})-\d\d-\d\d$/)?.[1] || "";
  // the heading of a tournament has its date; the day stands with a game only when there were several
  const dayOf = (game, whole) => {
    if (!yearOf(game)) return "";
    const [year, month, day] = game.date.split("-");
    return window.courtLanguage?.() === "en"
      ? new Date(year, month - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(whole && { year: "numeric" }) })
      : `${whole ? `${year}.` : ""}${month}.${day}`;
  };
  const about = (game, date) => [STAGES[game.stage] && `<span>${STAGES[game.stage]}</span>`, date && `<span translate="no">${date}</span>`].filter(Boolean).join(" ");
  // "2026.12.20", or "2026.08.02 ~ 11.15" for games on several days of one year
  const datesOf = (games) => {
    const held = games.filter(yearOf).sort((one, two) => one.date.localeCompare(two.date)), first = held[0], last = held.at(-1);
    if (!first || first.date === last.date) return first ? dayOf(first, true) : "";
    const english = window.courtLanguage?.() === "en";
    return `${dayOf(first, !english)} ~ ${dayOf(last, english)}`;
  };
  const pair = (game) => (game.teams ? `${escape(game.teams.home)} vs ${escape(game.teams.away)}` : escape(cupOf(game)));

  async function showGames() {
    const all = await contents, { clips } = all, home = !opened;
    const teamsOf = (game) => [game.teams?.home, game.teams?.away].filter((name) => name && !["Home", "Away"].includes(name));
    // the years to choose from, once there is more than one
    const years = [...new Set(all.games.map(yearOf).filter(Boolean))].sort().reverse();
    const year = years.length > 1 && years.includes(link().get("year")) ? link().get("year") : "";
    const ofYear = all.games.filter((game) => !year || yearOf(game) === year)
      .sort((one, two) => (two.date || "").localeCompare(one.date || "") || ORDER.indexOf(two.stage) - ORDER.indexOf(one.stage));
    const teams = [...new Set(ofYear.flatMap(teamsOf))].sort((one, two) => one.localeCompare(two, "ko"));
    const team = teams.includes(link().get("team")) ? link().get("team") : "";
    const filter = document.getElementById("gameFilter");
    filter.classList.toggle("hidden", !home || !teams.length);
    // the same choices as menus: on a phone the buttons would take several rows (shared.css)
    const menu = (kind, label, every, names, chosen) => `<select data-kind="${kind}" aria-label="${label}"><option value="">${every}</option>${
      names.map((name) => `<option value="${escape(name)}" translate="no"${name === chosen ? " selected" : ""}>${escape(name)}</option>`).join("")}</select>`;
    const choice = (one) => `<button type="button" class="seg${one === year ? " active" : ""}" data-year="${one}" aria-pressed="${one === year}">${one || "모든 연도"}</button>`;
    filter.innerHTML = (years.length > 1 ? `<div role="group" aria-label="연도">${["", ...years].map(choice).join("")}</div>` : "")
      + `<div role="group" aria-label="팀">${["", ...teams].map((name) => `<button type="button" class="seg${name === team ? " active" : ""}" data-team="${escape(name)}" aria-pressed="${name === team}"${name ? " translate=\"no\"" : ""}>${escape(name) || "전체"}</button>`).join("")}</div>`
      + `<div class="f-menus">${menu("team", "팀", "모든 팀", teams, team)}${years.length > 1 ? menu("year", "연도", "모든 연도", years, year) : ""}</div>`;
    const games = !home ? [gameOf(all, opened)] : ofYear.filter((game) => !team || teamsOf(game).includes(team));
    const button = (id, label, points) => `<button type="button" class="btn" data-go="${id}"${id === opened ? ' aria-current="page"' : ""}><span>${label}</span>${
      points ? `<span class="q-score" translate="no">${points[0]} : ${points[1]}</span>` : ""}</button>`;
    // a tournament is held again the next year: each year has a shelf of its own
    const shelfOf = (game) => JSON.stringify([cupOf(game), yearOf(game)]);
    const onShelf = (key) => all.games.filter((game) => shelfOf(game) === key);
    const daysOf = (game) => new Set(onShelf(shelfOf(game)).map((each) => each.date)).size;
    const rows = await Promise.all(games.map(async (game) => {
      const whole = game.id && !clips[game.id] ? await wholeGame(game.id) : null, ids = whole ? quartersOf(game) : [];
      // some quarters are still to come: their points so far are no result of the game
      const open = game.id && game.quarters.some((quarter) => !quarter.id);
      const sum = open ? null : whole?.points.reduce((so_far, points) => so_far.map((value, side) => value + points[side]), [0, 0]);
      const progress = open ? `<span class="s-open">분석 진행 중</span>` : "";
      if (home) {
        const first = clips[game.id] || clips[game.quarters.find((quarter) => clips[quarter.id])?.id];
        return `<a class="shared-game" href="${escape(linkTo(game.id || game.quarters.find((quarter) => quarter.id)?.id))}">
          ${first ? `<img alt="" loading="lazy" src="https://i.ytimg.com/vi/${escape(first.video)}/hqdefault.jpg" />` : ""}
          <span class="s-line" translate="no"><b>${pair(game)}</b>${sum ? `<b class="q-score">${sum[0]} : ${sum[1]}</b>` : ""}</span>
          <span class="s-about">${progress}${about(game, daysOf(game) > 1 && dayOf(game))}</span></a>`;
      }
      return `<div class="shared-game">
        <div class="s-name"><b translate="no">${pair(game)}</b><span class="s-about"><span translate="no">${escape(cupOf(game))}</span> ${about(game, dayOf(game, true))} ${progress}</span></div>
        <nav class="quarter-nav" aria-label="쿼터">${game.id && whole ? button(game.id, open ? "분석된 쿼터" : "경기 전체", sum) : ""}${game.quarters.map((quarter) => (quarter.id
          ? button(quarter.id, `${quarter.quarter}Q`, whole?.points[ids.indexOf(quarter.id)])
          : `<button type="button" class="btn" disabled title="아직 분석하지 않았습니다"><span>${quarter.quarter}Q</span></button>`)).join("")}</nav></div>`;
    }));
    const shelf = (key) => {
      const [cup] = JSON.parse(key), dates = datesOf(onShelf(key));
      return `<section class="shelf"><h2 translate="no">${escape(cup)}${dates ? ` <span>${dates}</span>` : ""}</h2><div>${rows.filter((_, at) => shelfOf(games[at]) === key).join("")}</div></section>`;
    };
    if (home !== !opened || (home && (team !== (filter.querySelector("[data-team].active")?.dataset.team ?? "") || year !== (filter.querySelector("[data-year].active")?.dataset.year ?? "")))) return;  // gone elsewhere meanwhile
    document.getElementById("sharedList").innerHTML = home ? [...new Set(games.map(shelfOf))].map(shelf).join("") : rows.join("");
    // all games: without the team or the year that was chosen
    const every = link(), way = document.getElementById("allGames");
    for (const key of ["open", "team", "year", "stats", "playbook"]) every.delete(key);
    way.href = `#${every}`;
    if (home && !link().has("stats") && !link().has("playbook")) way.setAttribute("aria-current", "page"); else way.removeAttribute("aria-current");
  }

  /* the corrections of what is open, newest first */
  const STATE = { open: "검토 전", enough: "승인됨", accept: "반영됨", reject: "미반영", undone: "되돌림", lost: "적용 불가" };
  const ACTION = { merge_prev: "앞 플레이와 합치기", merge_next: "뒤 플레이와 합치기", split: "플레이 나누기", change: "플레이 수정", delete: "플레이 삭제" };
  const KIND = { add: "기록 추가", patch: "기록 수정", remove: "기록 삭제", answer: "질문에 답함" };
  async function showEdits() {
    const box = document.getElementById("sharedEdits"), all = await contents;
    box.classList.toggle("hidden", !log || log.mode === "off" || !opened);
    if (!log || !opened) return;
    const { fmtTime, EVENT_LABEL } = window.courtWords, game = gameOf(all, opened);
    const ids = all.clips[opened] ? [opened] : quartersOf(game), { undos, state, points, votes } = await read(), rows = [];
    const words = (event, tracks, teams, when) => {
      const number = tracks.find((track) => track.track_id === event.track_id)?.jersey_number;
      return `<span>${when(event.t)}</span> <b>${EVENT_LABEL[event.type] || ""}</b> <span>${escape([["2pt", "3pt"].includes(event.shot_type) ? event.shot_type : "", teams[event.team], number != null ? `#${number}` : ""].filter(Boolean).join(" "))}</span>`;
    };
    for (const id of ids) {
      const base = ids.length === 1 && results.has(id) ? await result(id) : all.counted[id], edits = await editsOf(id);
      const { skipped, changes } = CourtEdits.replay(base, active(edits), fpsOf(all, id)), { tracks, team_names: teams } = all.counted[id];
      const when = (time) => fmtTime(videoTime(all.clips[id])(time));
      for (const edit of edits) {
        if (!Object.hasOwn(KIND, edit.kind) && edit.kind !== "play") continue;
        const did = changes.get(edit.id), say = (event) => words(event, tracks, teams, when);
        const what = edit.kind === "play" ? (did?.before ? `<span>${when(did.before.start_t)} ~ ${when(did.before.end_t)}</span>` : "")
          : [did?.before?.type === "check" ? "" : did?.before && say(did.before), did?.after.map(say).join(", ")].filter(Boolean).join(" → ");
        rows.push({ ...edit, what, quarter: game.quarters.find((quarter) => quarter.id === id)?.quarter, label: KIND[edit.kind] || ACTION[edit.body?.action] || "", now: skipped.has(edit.id) ? "lost" : edit.state, votes: votes.get(edit.id) });
      }
    }
    rows.sort((one, two) => two.at - one.at);
    const undoOf = (id) => undos.findLast((undo) => undo.undo === id)?.id, waiting = log.waiting.length;
    const mine = (row) => (row.by ? row.by === signIn?.uid : row.who === visitor());
    const who = (row) => (mine(row) ? "<span>나</span>" : `<span>방문자</span> ${/^[0-9a-f]{4}$/.test(row.who) ? row.who : "?"}`)
      + (row.by ? ` · <span>${EditLog.rankOf(points[row.by]).name}</span>` : "");
    const vote = (row, v, label) => `<button type="button" class="btn ghost small${row.votes.mine === v ? " active" : ""}" data-vote="${v}" aria-pressed="${row.votes.mine === v}">${label}</button>`;
    const voting = (row) => {
      if (!signIn || log.mode !== "edit" || row.now !== "open" || row.at === Infinity) return "";
      const { yes, no } = row.votes;
      return `<small class="votes"><span>승인 수</span> ${Math.min(yes, EditLog.NEEDED)}/${EditLog.NEEDED}${no ? ` · <span>반대 수</span> ${no}` : ""}</small>${
        mine(row) ? "" : vote(row, 1, "승인") + vote(row, -1, "반대")}`;
    };
    const chip = (row) => (row.now === "open" && row.votes.enough ? "enough" : row.now);
    showMe(points);
    document.getElementById("sharedEditCount").textContent = String(rows.length);
    document.getElementById("sharedEditRows").innerHTML = (log.mode === "read" ? `<p class="hint">${EDITS_OFF}</p>` : "")
      + (waiting ? `<p class="hint">아직 보내지 못한 수정이 있습니다. 연결되면 자동으로 보냅니다.</p>` : "")
      + (rows.slice(0, 200).map((row) => `<div class="shared-edit" data-edit-id="${row.id}">
        <div><small>${row.quarter && ids.length > 1 ? `${row.quarter}Q ` : ""}${row.at === Infinity ? "<span>보내는 중</span>" : new Date(row.at).toLocaleString()} ${who(row)}</small>
          <div><span>${row.label}</span> ${row.what}</div></div>
        <div class="row tight"><span class="chip ${{ accept: "good", enough: "good", open: "unreviewed" }[chip(row)] || ""}">${STATE[chip(row)]}</span>${voting(row)}${
          log.mode !== "edit" || !["open", "lost", "undone"].includes(row.now) ? "" : row.now === "undone"
            ? `<button type="button" class="btn ghost small" data-undo="${undoOf(row.id)}">다시 적용</button>`
            : `<button type="button" class="btn ghost small" data-undo="${row.id}">되돌리기</button>`}</div></div>`).join("")
        || `<p class="hint">아직 수정한 사람이 없습니다.</p>`);
  }

  /* videos asked for (requests.js) */
  const asking = globalThis.VideoRequests && new VideoRequests({
    say: (text) => say(text), who: () => visitor(), sign: () => sign("in"),
    open: (id) => document.dispatchEvent(new CustomEvent("open-job", { detail: id })),
  });
  const showAsking = async () => asking.show(log, signIn, await contents, (await read()).requests);

  /* who is signed in, the rank, and what is missing to the next */
  function showMe(points) {
    const box = document.getElementById("sharedMe");
    if (!signIn) { box.innerHTML = ""; return; }
    if (!signIn.uid) {
      box.innerHTML = `<div class="row tight"><button type="button" class="btn ghost small" data-sign="in">Google로 로그인</button>
        <span class="hint">로그인하면 다른 사람의 수정을 승인하고 등급을 올릴 수 있습니다. 보기와 수정은 로그인 없이도 됩니다.</span></div>
        <p class="hint">이름과 이메일은 다른 방문자에게 보이지 않습니다. 페이지 관리자는 계정 목록에서 이메일을 볼 수 있습니다.</p>`;
      return;
    }
    const mine = points[signIn.uid] || 0, rank = EditLog.rankOf(mine), next = EditLog.RANKS.findLast(({ from }) => from > mine);
    box.innerHTML = `<div class="row tight"><b><span>방문자</span> ${signIn.code}</b><span class="chip good">${rank.name}</span>
      <span class="hint"><span>반영된 수정</span> ${mine}${next ? ` · <span>다음 등급</span> <span>${next.name}</span> ${next.from}` : ""}</span>
      <button type="button" class="btn ghost small" data-sign="out">로그아웃</button></div>`;
  }

  async function sign(way) {
    try { await (way === "in" ? signIn.enter() : signIn.leave()); } catch (error) {
      if (!/popup-closed|cancelled-popup/.test(error.code || "")) say("로그인하지 못했습니다. 팝업이 막혀 있는지 확인하세요");
    }
  }

  async function start() {
    const list = document.getElementById("sharedList");
    let games, clips;
    try {
      ({ games, clips } = await contents);
    } catch (_) {
      const said = link().get("key") || "";
      document.body.classList.add("locked");
      list.innerHTML = `<p class="hint">${!said ? "이 페이지는 공유 링크로만 열 수 있습니다." : said.length > 42 ? "만료된 링크입니다. 새 링크를 요청해 주세요."
        : "이 링크로는 열 수 없습니다. 링크 전체를 복사했는지 확인하세요."}</p>`;
      return;
    }
    document.addEventListener("job-opened", (event) => {
      if (!opened) scrollTo(0, 0);
      opened = event.detail;
      openClip = clips[opened] || null;
      document.body.classList.remove("home");
      if (link().get("open") !== opened) history.pushState(null, "", linkTo(opened));
      showGames();
      showEdits();
    });
    list.addEventListener("click", (event) => {
      const id = event.target.closest("[data-go]")?.dataset.go;
      if (id) document.dispatchEvent(new CustomEvent("open-job", { detail: id }));
    });
    // kept in the address, so it is still chosen after coming back from a game
    const choose = (kind, value) => {
      const now = link();
      if (value) now.set(kind, value); else now.delete(kind);
      history.replaceState(null, "", `#${now}`);
      document.getElementById("brand").href = linkTo(null);
      showGames();
    };
    const filter = document.getElementById("gameFilter");
    filter.addEventListener("click", ({ target }) => {
      const chosen = target.closest("[data-team], [data-year]")?.dataset;
      if (chosen) choose("year" in chosen ? "year" : "team", chosen.year ?? chosen.team);
    });
    filter.addEventListener("change", ({ target }) => {
      const { kind } = target.dataset;
      choose(kind, target.value);
    });
    document.getElementById("allGames").addEventListener("click", (event) => {
      if (!document.body.classList.contains("home") || link().has("stats") || link().has("playbook")) return;     // from elsewhere: an ordinary link
      event.preventDefault();
      history.replaceState(null, "", event.currentTarget.hash);
      document.getElementById("brand").href = linkTo(null);
      showGames();
      scrollTo({ top: 0, behavior: "smooth" });
    });
    const askWords = () => { document.getElementById("askOpen").innerHTML = window.courtLanguage?.() === "en" ? "Request video" : "영상 요청"; };
    askWords();
    document.addEventListener("language", () => { askWords(); showGames(); });
    const sheet = document.getElementById("askNew");
    document.getElementById("askOpen").addEventListener("click", () => sheet.showModal());
    sheet.addEventListener("click", ({ target }) => { if (target === sheet || target.closest("[data-close]")) sheet.close(); });
    document.getElementById("sharedMe").addEventListener("click", (event) => {
      const way = event.target.closest("[data-sign]")?.dataset.sign;
      if (way) sign(way);
    });
    // fetched before the button is pressed: browsers only allow a popup right after a press
    document.getElementById("sharedEdits").addEventListener("toggle", (event) => { if (event.target.open) signIn?.load().catch(() => {}); });
    document.getElementById("sharedEditRows").addEventListener("click", async (event) => {
      const pressed = event.target.closest("[data-vote]");
      if (pressed) {
        if (!signIn.uid) return sign("in");
        pressed.disabled = true;
        const v = pressed.getAttribute("aria-pressed") === "true" ? 0 : Number(pressed.dataset.vote);
        try { await log.vote(pressed.closest("[data-edit-id]").dataset.editId, v); } catch (error) { say(error.message); pressed.disabled = false; }
        return;
      }
      const undo = event.target.closest("[data-undo]")?.dataset.undo;
      if (!undo) return;
      event.target.disabled = true;
      try { await log.add({ undo, who: visitor() }); } catch (error) { say(error.message); }
    });
    const ids = games.flatMap((game) => [game.id, ...game.quarters.map((quarter) => quarter.id)]).filter(Boolean);
    // the address says what is open, so links, the logo and the browser's Back button all work
    const route = () => {
      const wanted = link().get("open");
      if (ids.includes(wanted)) {
        if (wanted !== opened) document.dispatchEvent(new CustomEvent("open-job", { detail: wanted }));
        return;
      }
      opened = null;
      document.body.classList.add("home");
      for (const id of ["video", "playVideo", "gameVideo"]) document.getElementById(id)?.pause?.();
      scrollTo(0, 0);
      showGames();
      showEdits();
      if (log) showAsking();
    };
    if (!ids.includes(link().get("open"))) route();
    // a slow database must not hold up the game
    await Promise.race([startLog(), new Promise((go) => setTimeout(go, 2500))]).catch(() => {});
    window.addEventListener("hashchange", route);
    route();
  }

  // a pasted link with another key is another page
  let key = link().get("key");
  window.addEventListener("hashchange", () => { if (link().get("key") !== key) location.reload(); });

  document.addEventListener("DOMContentLoaded", () => {
    document.body.classList.toggle("home", !link().get("open"));
    document.getElementById("brand").href = linkTo(null);
    // boxes cannot be drawn on YouTube's player: its times are those of the analysed video
    for (const head of document.querySelectorAll(".section-table th[title='영상에서의 시간입니다']")) head.title = "유튜브 영상에서의 시간입니다";
    for (const id of ["evT", "playStart", "playEnd"]) document.getElementById(id).title = "유튜브 영상에서의 시간입니다";
    for (const id of ["overlayToggle", "playBoxesToggle"]) document.getElementById(id).checked = true;
    document.addEventListener("focusin", (event) => { if (event.target.matches(".section-table input")) event.target.blur(); });
    setTimeout(start);                           // app.js has bound its buttons by then
  });
})();
