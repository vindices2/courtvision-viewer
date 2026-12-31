/* The shared list of edits: an online database that can only be added to.
 *
 * It speaks Firebase's plain web interface. The place of the list comes from the
 * key in the link and every entry is locked with that key, so the database knows
 * neither the game nor what was changed. An entry holds
 *   an edit      { quarter, made, kind, target, body, who }   (see edits.js)
 *   an undo      { undo: id of the entry, who }
 *   a request    { request: { video, start, end }, who }      (see requests.js)
 *   a decision   { of: id, verdict, turn, sign }   only the owner can sign one
 * Beside it, not locked: `by`, the account that made it if somebody was signed in,
 * and `votes`, one per account: { account: { v: 1 or -1, at } }. The database sees
 * to it that nobody votes for others, twice or for an own edit.
 */
(() => {
  const bytes = (text) => new TextEncoder().encode(text);
  const toBase64 = (data) => btoa(String.fromCharCode(...new Uint8Array(data)));
  const fromBase64 = (text) => Uint8Array.from(atob(text), (sign) => sign.charCodeAt(0));
  const hex = (data) => Array.from(new Uint8Array(data), (value) => value.toString(16).padStart(2, "0")).join("");
  const newId = () => hex(crypto.getRandomValues(new Uint8Array(10)));
  const RETRY_MS = 15000, POLL_MS = 60000, MOST_WAITING = 200;
  const VERDICTS = ["accept", "reject", "queued", "working", "declined"], NEEDED = 3;      // the last three: of requests
  const RANK_MS = 3 * 86400 * 1000;              // one rank up is worth this much waiting in the queue
  // from this many accepted edits on: the rank, and how much its approval counts
  const RANKS = [{ from: 50, name: "올스타", worth: 2 }, { from: 10, name: "주전", worth: 1 }, { from: 0, name: "루키", worth: 1 }];
  const rankOf = (points) => RANKS.find(({ from }) => (points || 0) >= from);

  class EditLog extends EventTarget {
    entries = new Map();        // id -> { id, at, ...what it says }
    waiting = [];               // [{ id, c, by }] made here, not in the database yet
    votes = new Map();          // id -> { account: 1 or -1 }
    blocked = {};
    mode = "off";               // "edit", "read" or "off"

    constructor(key, { url, owner }, signIn = null) {
      super();
      this.signIn = signIn;
      Object.assign(this, { keyBytes: key, url: url.replace(/\/$/, ""), ownerBytes: fromBase64(owner) });
    }

    async open() {
      const sign = await crypto.subtle.importKey("raw", this.keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      this.room = hex(await crypto.subtle.sign("HMAC", sign, bytes("room"))).slice(0, 32);
      this.key = await crypto.subtle.importKey("raw", this.keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
      this.owner = await crypto.subtle.importKey("raw", this.ownerBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      this.store = `cv-waiting-${this.room}`;
      try { this.waiting = JSON.parse(localStorage.getItem(this.store)) || []; } catch (_) { /* nothing kept */ }
      for (const { id, c, by } of this.waiting) await this.take(id, { c, by, at: Infinity });
      await this.look();
      this.listen();
      this.send();
      window.addEventListener("online", () => { this.look(); this.listen(); this.send(); });
    }

    async ask(path, options, token) {
      const answer = await fetch(`${this.url}/${path}.json${token ? `?auth=${encodeURIComponent(token)}` : ""}`, { cache: "no-store", signal: AbortSignal.timeout(20000), ...options });
      if (!answer.ok) throw Object.assign(new Error(`${answer.status}`), { status: answer.status });
      return answer.json();
    }

    async lock(id, says) {
      const once = crypto.getRandomValues(new Uint8Array(12));
      const locked = await crypto.subtle.encrypt({ name: "AES-GCM", iv: once, additionalData: bytes(`edit:${id}`) }, this.key, bytes(JSON.stringify(says)));
      return toBase64(new Uint8Array([...once, ...new Uint8Array(locked)]));
    }

    // one entry from the database; whatever cannot be unlocked is not ours
    async take(id, row) {
      const known = this.entries.get(id);
      if (known && known.at !== Infinity) return false;
      if (!/^[0-9a-f]{20}$/.test(id) || typeof row?.c !== "string" || typeof row.at !== "number") return false;
      try {
        const data = fromBase64(row.c);
        const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: bytes(`edit:${id}`) }, this.key, data.slice(12));
        const says = JSON.parse(new TextDecoder().decode(plain));
        if (says?.of !== undefined && !(await this.signed(says))) return false;
        this.entries.set(id, { ...says, id, at: row.at, by: typeof row.by === "string" ? row.by : null });
        return true;
      } catch (_) { return false; }
    }

    async signed({ of, verdict, turn, sign }) {
      if (!VERDICTS.includes(verdict) || !Number.isInteger(turn)) return false;
      return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, this.owner, fromBase64(sign), bytes(`${this.room}:${of}:${verdict}:${turn}`));
    }

    async takeAll(rows) {
      let fresh = false;
      for (const [id, row] of Object.entries(rows || {})) {
        fresh = (await this.take(id, row)) || fresh;
        const given = Object.fromEntries(Object.entries(row?.votes || {}).map(([account, vote]) => [account, vote?.v]));
        if (JSON.stringify(given) !== JSON.stringify(this.votes.get(id) || {})) { this.votes.set(id, given); fresh = true; }
      }
      const sent = this.waiting.filter(({ id }) => this.entries.get(id)?.at !== Infinity);
      if (sent.length) this.keep(this.waiting.filter((row) => !sent.includes(row)));
      if (fresh) this.changed();
    }

    changed() { this.dispatchEvent(new Event("change")); }

    async look() {
      try {
        const mode = await this.ask(`open/${this.room}`);
        const now = ["edit", "read"].includes(mode) ? mode : "off";
        const other = now !== this.mode;
        this.mode = now;
        if (now !== "off") {
          this.blocked = (await this.ask("blocked").catch(() => null)) || {};
          await this.takeAll(await this.ask(`rooms/${this.room}`));
        }
        if (other) this.changed();
      } catch (_) { /* no connection: asked again later */ }
    }

    // the database tells of new entries by itself; without that, ask every minute
    listen() {
      this.stream?.close();
      clearInterval(this.poll);
      const stream = this.stream = new EventSource(`${this.url}/rooms/${this.room}.json`);
      const told = async ({ data }) => {
        const { path, data: rows } = JSON.parse(data) || {};
        const [, id, rest] = (path || "").split("/");
        if (rest) await this.takeAll({ [id]: await this.ask(`rooms/${this.room}/${id}`) }).catch(() => {});   // a vote
        else await this.takeAll(id ? { [id]: rows } : rows);
      };
      stream.addEventListener("put", told);
      stream.addEventListener("patch", told);
      stream.onopen = () => { clearInterval(this.poll); this.poll = null; };
      stream.onerror = () => { this.poll ||= setInterval(() => {
        this.look();
        if (stream.readyState === EventSource.CLOSED) this.listen();
      }, POLL_MS); };
    }

    keep(rows) {
      this.waiting = rows;
      try { localStorage.setItem(this.store, JSON.stringify(rows)); } catch (_) { /* this visit only */ }
    }

    async add(says) {
      if (this.waiting.length >= MOST_WAITING) throw new Error("보내지 못한 수정이 너무 많습니다. 인터넷 연결을 확인하세요");
      const id = newId(), c = await this.lock(id, says), by = this.signIn?.uid || null;
      this.entries.set(id, { ...says, id, at: Infinity, by });
      this.keep([...this.waiting, { id, c, by }]);
      this.changed();
      this.send();
      return id;
    }

    async send() {
      if (this.sending) return;
      this.sending = true;
      clearTimeout(this.again);
      try {
        while (this.waiting.length) {
          const { id, c, by } = this.waiting[0];
          try {
            const token = by && await this.signIn?.token(by).catch(() => null);      // signed out since: without the account
            const body = JSON.stringify({ c, at: { ".sv": "timestamp" }, ...(token ? { by } : {}) });
            await this.take(id, await this.ask(`rooms/${this.room}/${id}`, { method: "PUT", body }, token));
          } catch (error) {
            if (![400, 401, 403].includes(error.status)) throw error;
            // refused: it is there already, or editing was switched off
            await this.look();
            if (this.entries.get(id)?.at === Infinity) {
              if (this.mode === "edit" && !this.refused?.has(id)) { (this.refused ||= new Set()).add(id); throw error; }
              this.entries.delete(id);
              this.dispatchEvent(new Event("refused"));
            }
          }
          this.keep(this.waiting.filter((row) => row.id !== id));
          this.changed();
        }
      } catch (_) { this.again = setTimeout(() => this.send(), RETRY_MS); }
      this.sending = false;
    }

    // one vote for each account: 1 approves, -1 objects, 0 takes it back
    async vote(id, v) {
      const uid = this.signIn?.uid, token = await this.signIn?.token(uid);
      if (!token) throw new Error("먼저 로그인하세요");
      const path = `rooms/${this.room}/${id}/votes/${uid}`;
      try {
        await this.ask(path, v ? { method: "PUT", body: JSON.stringify({ v, at: { ".sv": "timestamp" } }) } : { method: "DELETE" }, token);
      } catch (error) {
        throw new Error([400, 401, 403].includes(error.status) ? "이 수정은 승인할 수 없습니다" : "연결할 수 없습니다. 잠시 후 다시 시도해 주세요");
      }
      await this.takeAll({ [id]: await this.ask(`rooms/${this.room}/${id}`) });
    }

    /* Everything in its order: { edits, undos, state, points, votes }. `state` tells
     * of each edit whether it is "open", "undone", "accept" or "reject"; `points` of
     * each account how many more edits were accepted than rejected. */
    read(decided = {}) {
      const rows = [...this.entries.values()].sort((one, two) => (one.at === two.at ? (one.id < two.id ? -1 : 1) : one.at - two.at));
      const last = new Map(Object.entries(decided).map(([id, verdict]) => [id, { verdict, turn: 0 }]));
      for (const row of rows) if (row.of !== undefined && row.turn > (last.get(row.of)?.turn ?? -1)) last.set(row.of, row);
      const place = new Map(rows.map((row, index) => [row.id, index])), undone = new Set();
      // an undo can be undone itself: the newest one counts first
      rows.toReversed().forEach((row) => {
        if (typeof row.undo === "string" && !undone.has(row.id) && place.get(row.undo) < place.get(row.id)) undone.add(row.undo);
      });
      const state = new Map(rows.filter((row) => row.of === undefined)
        .map((row) => [row.id, last.get(row.id)?.verdict || (undone.has(row.id) ? "undone" : "open")]));
      const edits = rows.filter((row) => row.kind !== undefined), points = {};
      for (const { id, by } of edits) if (by) points[by] = (points[by] || 0) + ({ accept: 1, reject: -1 }[state.get(id)] || 0);
      for (const account of Object.keys(points)) points[account] = Math.max(points[account], 0);
      const votes = new Map(edits.map(({ id, by }) => {
        const given = Object.entries(this.votes.get(id) || {}).filter(([account]) => account !== by && !Object.hasOwn(this.blocked, account));
        const yes = given.filter(([, v]) => v === 1).reduce((sum, [account]) => sum + rankOf(points[account]).worth, 0);
        const no = given.filter(([, v]) => v === -1).length;
        return [id, { yes, no, enough: yes >= NEEDED && !no, mine: this.votes.get(id)?.[this.signIn?.uid] || 0 }];
      }));
      const undos = rows.filter((row) => row.undo !== undefined);
      return { edits, undos, state, points, votes, requests: this.requests(rows, undos, last, points) };
    }
  }

  /* Videos asked for, the next one first: approved before others, and in there by
   * time, where a rank counts like days of waiting. Only who asked can withdraw. */
  EditLog.prototype.requests = (rows, undos, last, points) => rows.filter(({ request, by }) => by && /^[\w-]{11}$/.test(request?.video)
    && [request.start, request.end].every((time) => time == null || (Number.isInteger(time) && time >= 0 && time < 1e6)))
    .map(({ id, at, by, who, request: { video, start, end } }) => {
      const said = last.get(id)?.verdict || "open", gone = undos.some((undo) => undo.undo === id && undo.by === by);
      const rank = RANKS.length - 1 - RANKS.indexOf(rankOf(points[by]));
      return { id, at, by, who, video, start: start ?? null, end: end ?? null, rank, state: gone && ["open", "queued"].includes(said) ? "withdrawn" : said };
    })
    .sort((one, two) => (one.state !== "queued") - (two.state !== "queued") || (one.at - one.rank * RANK_MS) - (two.at - two.rank * RANK_MS) || (one.id < two.id ? -1 : 1));

  Object.assign(EditLog, { NEEDED, RANKS, rankOf });
  globalThis.EditLog = EditLog;
})();
