/* Asking for a video on the shared page. A request holds the number of a YouTube
 * video, the times of the game in it and the account that asks, nothing typed. */
(() => {
  const MOST = 3;                                // waiting requests of one account
  const STATE = { open: "승인 대기", queued: "승인됨", working: "분석 중", declined: "거절됨", posted: "게시됨" };
  const escape = (text) => String(text ?? "").replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
  const clock = (time) => [Math.floor(time / 3600), Math.floor(time / 60) % 60, time % 60].map((part, at) => (at ? String(part).padStart(2, "0") : part)).join(":");

  // the video's number in any of YouTube's own addresses
  function videoOf(text) {
    let address;
    try { address = new URL(/^https?:\/\//.test(text) ? text : `https://${text}`); } catch (_) { return null; }
    const host = address.hostname.replace(/^(www|m|music)\./, "");
    const id = host === "youtu.be" ? address.pathname.split("/")[1]
      : ["youtube.com", "youtube-nocookie.com"].includes(host) ? address.searchParams.get("v") || address.pathname.match(/^\/(?:live|embed|shorts|v)\/([^/]+)/)?.[1] : null;
    return /^[\w-]{11}$/.test(id || "") ? id : null;
  }

  // "1:02:03", "62:03" or seconds; null if empty, NaN if it is no time
  function seconds(text) {
    if (!text.trim()) return null;
    if (!/^\d+(:[0-5]?\d){0,2}$/.test(text.trim())) return NaN;
    return text.trim().split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  }

  class VideoRequests {
    titles = new Map();
    constructor(page) {
      this.page = page;
      document.addEventListener("DOMContentLoaded", () => {
        document.getElementById("askForm").addEventListener("submit", (event) => { event.preventDefault(); this.ask(); });
        // fetched before the button is pressed: browsers only allow a popup right after a press
        document.getElementById("askForm").addEventListener("focusin", () => this.signIn?.load().catch(() => {}));
        document.getElementById("sharedAskRows").addEventListener("click", async ({ target }) => {
          if (target.dataset.watch) page.open(target.dataset.watch);
          if (!target.dataset.withdraw) return;
          target.disabled = true;
          try { await this.log.add({ undo: target.dataset.withdraw, who: page.who() }); } catch (error) { page.say(error.message); }
        });
      });
    }

    show(log, signIn, contents, rows) {
      Object.assign(this, { log, signIn, contents, rows });
      const box = document.getElementById("sharedAsk");
      box.classList.toggle("hidden", !signIn || !log || log.mode === "off");
      document.getElementById("askOpen").classList.toggle("hidden", !signIn || log?.mode !== "edit");
      if (document.body.classList.contains("home")) this.draw();
      const count = document.getElementById("sharedAskCount"), waiting = this.waiting().length;
      count.textContent = String(waiting);
      count.classList.toggle("hidden", !waiting);
    }

    waiting() { return this.rows.filter((row) => ["open", "queued"].includes(row.state) && !this.posted(row)); }

    // the first quarter on this page that comes from the wanted part of the video
    posted({ video, start, end }) {
      return Object.entries(this.contents.clips).find(([, clip]) => {
        const from = clip.offset + clip.pieces[0][1];
        return clip.video === video && from >= (start ?? 0) - 60 && from <= (end ?? Infinity);
      })?.[0];
    }

    // what is wrong is said in the window: a message on the page would be behind it
    tell(text) {
      document.getElementById("askSaid").textContent = text;
      if (text) this.page.say(text);
    }

    async ask() {
      const field = (id) => document.getElementById(id), say = (text) => this.tell(text);
      this.tell("");
      const video = videoOf(field("askLink").value.trim()), start = seconds(field("askStart").value), end = seconds(field("askEnd").value);
      if (!video) return say("YouTube 링크가 아닙니다");
      if (Number.isNaN(start) || Number.isNaN(end) || (end != null && end <= (start ?? 0))) return say("시작 시간과 종료 시간을 확인해 주세요");
      if (this.asking) return;                   // pressed twice
      this.asking = true;
      try {
        if (!this.signIn.uid) await this.page.sign();
        if (this.signIn.uid) await this.send(video, start, end);
      } finally { this.asking = false; }
    }

    async send(video, start, end) {
      const say = (text) => this.tell(text);
      this.rows = this.log.read().requests;      // what is drawn is a moment behind
      if (this.posted({ video, start, end })) return say("이미 이 페이지에 있는 경기입니다");
      const same = (row) => row.video === video && (row.start ?? 0) < (end ?? Infinity) && (start ?? 0) < (row.end ?? Infinity);
      if (this.rows.some((row) => ["open", "queued", "working"].includes(row.state) && same(row))) return say("이미 요청된 경기입니다");
      if (this.waiting().filter((row) => row.by === this.signIn.uid).length >= MOST) return say("요청은 한 번에 최대 3개까지 할 수 있습니다");
      const title = await this.title(video);
      if (title === null) return say("이 영상은 찾을 수 없거나 공개되지 않았습니다");
      try { await this.log.add({ request: { video, start, end }, who: this.page.who() }); } catch (error) { return say(error.message); }
      document.getElementById("askForm").reset();
      document.getElementById("askNew").close();
      this.page.say({ done: "요청했습니다" });
    }

    // from YouTube itself; null if there is no such video, "" if it could not be asked
    title(video) {
      if (!this.titles.has(video)) {
        this.titles.set(video, fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${video}`)}`)
          .then(async (answer) => (answer.ok ? (await answer.json()).title : answer.status < 500 ? null : ""))
          .catch(() => ""));
      }
      return this.titles.get(video);
    }

    async draw() {
      const turn = this.turn = (this.turn || 0) + 1, line = this.waiting().map(({ id }) => id);
      const rows = this.rows.filter((row) => row.state !== "withdrawn").slice(0, 100);
      const titles = await Promise.all(rows.map((row) => this.title(row.video)));
      if (turn !== this.turn) return;
      document.getElementById("sharedAskRows").innerHTML = rows.map((row, at) => {
        const posted = this.posted(row), state = posted ? "posted" : row.state, own = row.by === this.signIn?.uid, place = line.indexOf(row.id) + 1;
        const times = row.start == null && row.end == null ? "" : `${clock(row.start ?? 0)} ~ ${row.end == null ? "" : clock(row.end)}`;
        return `<div class="shared-edit" data-ask-id="${row.id}">
          <div class="ask-video"><img alt="" loading="lazy" src="https://i.ytimg.com/vi/${row.video}/mqdefault.jpg" />
            <div><a target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=${row.video}&t=${row.start || 0}s" translate="no">${escape(titles[at] || row.video)}</a>
              <small>${times} ${own ? "<span>나</span>" : `<span>방문자</span> ${/^[0-9a-f]{4}$/.test(row.who) ? row.who : "?"}`} · <span>${EditLog.RANKS.at(-1 - row.rank).name}</span></small></div></div>
          <div class="row tight">${place ? `<small><span>순서</span> ${place}</small>` : ""}<span class="chip ${{ queued: "good", working: "good", posted: "good", open: "unreviewed" }[state] || ""}">${STATE[state]}</span>${
            posted ? `<button type="button" class="btn ghost small" data-watch="${posted}">보기</button>` : ""}${
            own && place && this.log.mode === "edit" && row.at !== Infinity ? `<button type="button" class="btn ghost small" data-withdraw="${row.id}">취소</button>` : ""}</div></div>`;
      }).join("") || `<p class="hint">아직 요청한 영상이 없습니다.</p>`;
    }
  }
  Object.assign(VideoRequests, { videoOf, seconds });
  globalThis.VideoRequests = VideoRequests;
})();
