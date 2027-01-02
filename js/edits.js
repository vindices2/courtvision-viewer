/* The app's corrections, done in the browser for the shared page.
 *
 * Each part does what the server does, so an edit gives the same game here and
 * there: events (routes/events.py, questions.py), plays (plays_edit.py), box
 * scores (build_box_score and merge_box_scores in pipeline/stats_playbook.py)
 * and whole games (games.py). A change there needs the same change here;
 * scripts/smoke_test.py compares the two.
 *
 * Nothing here trusts an edit: it may come from anybody with the link. No edit
 * can carry free text: players' names stay in the browser they were typed in and
 * are put on the finished result there (`named`).
 */
(() => {
  class EditError extends Error {}
  const refuse = (text) => { throw new EditError(text); };

  /* ------------------------------------------------------- Python's numbers */
  // Python rounds an exact half to the even neighbour, JavaScript upwards
  function round(value, digits = 0) {
    if (value < 0) return -round(-value, digits);
    const halves = value * 2 ** (digits + 1);
    if (Number.isInteger(halves) && halves % 2) {
      const below = Math.floor(value * 10 ** digits);
      return (below % 2 ? below + 1 : below) / 10 ** digits;
    }
    return Number(value.toFixed(digits));
  }
  const total = (values) => values.reduce((sum, value) => sum + value, 0);
  const sorted = (rows, key) => [...rows].sort((one, two) => compare(key(one), key(two)));
  function compare(one, two) {
    if (Array.isArray(one)) {
      for (let index = 0; index < one.length; index += 1) {
        const order = compare(one[index], two[index]);
        if (order) return order;
      }
      return 0;
    }
    return one < two ? -1 : one > two ? 1 : 0;
  }
  function largest(rows, key) {                     // the first of equals, like max()
    let best = rows[0];
    for (const row of rows) if (compare(key(row), key(best)) > 0) best = row;
    return best;
  }

  /* ---------------------------------------------------- what an edit may say */
  const SIDES = ["home", "away"];
  const TYPES = ["shot_made", "shot_missed", "free_throw_made", "free_throw_missed", "rebound", "assist",
    "pass", "steal", "block", "turnover", "foul", "inbound", "jump_ball"];
  const OUTCOMES = ["3PT_MADE", "3PT_MISSED", "2PT_MADE", "2PT_MISSED", "FT_MADE", "FT_MISSED", "TURNOVER", "FOUL", "POSSESSION"];
  const ANSWERS = ["shot", "pass", "turnover", "block", "in_time", "late", "violation", "no_violation", "nothing", "home", "away"];
  const ACTIONS = ["merge_prev", "merge_next", "split", "change", "delete"];
  const ID = /^[\w-]{1,64}$/;

  const oneOf = (list) => (value) => list.includes(value);
  const number = (value) => Number.isFinite(value) && value >= 0 && value < 1e6;
  const whole = (value) => Number.isInteger(value) && value >= 0 && value < 1e8;
  const flag = (value) => typeof value === "boolean";
  const EVENT = {
    frame_index: whole, t: number, type: oneOf(TYPES), team: oneOf(SIDES), track_id: whole,
    shot_type: oneOf(["2pt", "3pt", "ft"]), made: flag, rebound_type: oneOf(["offensive", "defensive"]),
    detail: oneOf(["", "offensive rebound", "defensive rebound", "team rebound", "team turnover"]), assisted_by_track: whole,
  };
  // the kinds of edit: what each may carry, and what it must
  const KINDS = {
    add: { fields: EVENT, needs: ["t", "type"], nullable: true },
    patch: { fields: EVENT, needs: [], nullable: true, target: true },
    remove: { fields: {}, needs: [], target: true },
    answer: { fields: { answer: (value) => ANSWERS.includes(value) || /^(player_\d{1,6}|mine(_\d)?|new)$/.test(value), track_id: whole }, needs: ["answer"], nullable: true, target: true },
    play: { fields: { action: oneOf(ACTIONS), t: number, start_t: number, end_t: number, team: oneOf(SIDES), outcome: oneOf(OUTCOMES) }, needs: ["action"], target: true },
  };

  /* An edit is { id, kind, target, body }. Returns a clean copy or refuses it. */
  function check(edit) {
    const kind = Object.hasOwn(KINDS, edit?.kind) ? KINDS[edit.kind] : refuse("unknown edit");
    if (!ID.test(edit.id)) refuse("bad id");
    if (kind.target && !ID.test(String(edit.target))) refuse("bad target");
    const body = {};
    for (const [key, allowed] of Object.entries(kind.fields)) {
      const value = edit.body?.[key];
      if (value === undefined) continue;
      if (value === null ? !kind.nullable : !allowed(value)) refuse(`bad ${key}`);
      body[key] = value;
    }
    for (const key of kind.needs) if (body[key] == null) refuse(`${key} is missing`);
    return { id: edit.id, kind: edit.kind, target: kind.target ? String(edit.target) : null, body };
  }

  /* --------------------------------------------------------------- events */
  const inOrder = (events) => sorted(events, (event) => [event.t ?? 0, event.type ?? ""]);
  function worth(type, shotType) {
    if (type.startsWith("free_throw") || shotType === "ft") return 1;
    return shotType === "3pt" ? 3 : 2;
  }
  const find = (rows, key, id) => rows.find((row) => String(row[key]) === String(id)) || refuse("not found");

  const EMPTY = {
    period: 1, team: null, player_id: null, player_name: null, track_id: null, shot_type: null, court_xy: null,
    made: null, assisted_by: null, rebound_type: null, detail: "",
  };

  function add(result, { id, body }, fps) {
    const { assisted_by_track: _, ...said } = body;       // only known to a change
    const scored = ["shot_made", "free_throw_made"].includes(body.type);
    result.events.push({
      ...EMPTY, ...said, id, job_id: result.job_id, detail: body.detail ?? "",
      frame_index: body.frame_index ?? round(body.t * fps),
      points: scored ? worth(body.type, body.shot_type) : 0, confidence: 1, source: "manual",
    });
    result.events = inOrder(result.events);
  }

  const MAY_BE_EMPTY = ["made", "team", "track_id", "shot_type", "rebound_type", "assisted_by_track"];
  function patch(result, { target, body }) {
    const event = find(result.events, "id", target);
    for (const [key, value] of Object.entries(body)) if (value !== null || MAY_BE_EMPTY.includes(key)) event[key] = value;
    if (["shot_made", "free_throw_made"].includes(event.type)) {
      event.made = true;
      event.points = worth(event.type, event.shot_type);
    } else if (["shot_missed", "free_throw_missed"].includes(event.type)) {
      event.made = false;
      event.points = 0;
    }
    if (event.type.startsWith("free_throw")) event.shot_type = "ft";
    if (event.type === "rebound" && event.detail === "team rebound" && (event.track_id != null || event.player_id)) event.detail = `${event.rebound_type} rebound`;
    if (event.detail === "team turnover" && (event.type !== "turnover" || event.track_id != null || event.player_id)) event.detail = "";
    event.source = "manual";
    event.confidence = 1;
  }

  function remove(result, { target }) {
    find(result.events, "id", target);
    result.events = result.events.filter((event) => event.id !== target);
  }

  function answer(result, { id, target, body }) {
    const at = result.events.findIndex((event) => event.id === target && event.type === "check");
    if (at < 0) refuse("not found");
    const asked = result.events[at], who = body.track_id ?? null;
    const option = (asked.options || []).find((each) => each.answer === body.answer) || refuse("unknown answer");
    const track = (number) => result.tracks.find((each) => each.track_id === number);
    if (who !== null && (!track(who) || (track(who).team ?? null) !== (asked.team ?? null))) refuse("player not found in this team");
    const made = option.events.map((each, position) => {
      const event = {
        points: 0, period: 1, detail: "", player_id: null, court_xy: null, ...each,
        id: `${id}-${position}`, job_id: asked.job_id ?? null, source: "manual", confidence: 1,
      };
      if (position === 0 && who !== null && event.track_id !== who) Object.assign(event, { track_id: who, court_xy: null });
      if (event.type === "rebound") event.detail = `${event.rebound_type} rebound`;
      const player = event.track_id != null ? track(event.track_id) : null;
      if (player?.player_id) event.player_id = player.player_id;
      if (player?.name) event.player_name = player.name;
      return event;
    });
    result.events.splice(at, 1, ...made);
    result.events = result.events.filter((event) => !(option.removes || []).includes(event.id));
    result.events = inOrder(result.events);
  }

  // names known only to this browser; `nameOf(track)` gives one or nothing
  function named(result, nameOf) {
    const names = new Map(result.tracks.map((track) => [track.track_id, nameOf(track)]).filter(([, name]) => name));
    const put = (row, key) => (names.has(row.track_id) ? { ...row, [key]: names.get(row.track_id) } : row);
    return {
      ...result, tracks: result.tracks.map((track) => put(track, "name")), events: result.events.map((event) => put(event, "player_name")),
      ...(result.plays && { plays: result.plays.map((each) => ({ ...each, players: (each.players || []).map((player) => put(player, "name")) })) }),
    };
  }

  /* ---------------------------------------------------------------- plays */
  const TIMED = ["passes", "shots"];
  const SHORT_S = 0.5, TOUCH_S = 0.2;
  const without = (row, keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

  function cut(play, from, to) {
    const start = Math.max(from, play.start_t), end = Math.min(to, play.end_t + 0.001);
    if (end - start < 0.01) return null;
    const inside = (rows) => (rows || []).filter((row) => start <= row.t && row.t < end);
    const part = without(play, ["players", "ball", "holders", ...TIMED]);
    part.players = (play.players || []).map((each) => ({ ...each, points: inside(each.points) })).filter((each) => each.points.length);
    part.ball = inside(play.ball);
    for (const key of TIMED) part[key] = inside(play[key]);
    if (play.holders != null) {
      part.holders = play.holders.filter((holder) => holder.t_end > start && holder.t < end)
        .map((holder) => ({ ...holder, t: Math.max(holder.t, start), t_end: Math.min(holder.t_end, end) }));
    }
    const rate = (play.end_frame - play.start_frame) / Math.max(play.end_t - play.start_t, 1e-6);
    part.start_t = round(start, 3);
    part.end_t = round(Math.min(end, play.end_t), 3);
    part.start_frame = round(play.start_frame + (part.start_t - play.start_t) * rate);
    part.end_frame = round(play.start_frame + (part.end_t - play.start_t) * rate);
    return part;
  }

  function outcome(play) {
    const shots = play.shots || [], last = shots.at(-1);
    play.points = total(shots.map((shot) => Math.trunc(shot.points || 0)));
    play.outcome = last ? `${String(last.shot_type ?? "2pt").toUpperCase()}_${last.made ? "MADE" : "MISSED"}` : "POSSESSION";
  }

  function join(pieces) {
    const parts = sorted(pieces, (part) => part.start_t);
    const joined = { ...largest(parts, (part) => [Number(part.team_in_possession != null), part.end_t - part.start_t]) };
    const people = new Map();
    for (const each of parts.flatMap((part) => part.players || [])) {
      const known = people.get(each.track_id);
      if (known) known.points.push(...each.points);
      else people.set(each.track_id, { ...each, points: [...each.points] });
    }
    const everybody = [...people.values()];               // five a side, those seen longest
    joined.players = [...new Set(everybody.map((each) => each.team))].flatMap((team) =>
      sorted(everybody.filter((each) => each.team === team), (each) => -each.points.length).slice(0, 5));
    for (const key of ["ball", ...TIMED]) joined[key] = sorted(parts.flatMap((part) => part[key] || []), (row) => row.t);
    if (parts.some((part) => part.holders != null)) joined.holders = sorted(parts.flatMap((part) => part.holders || []), (row) => row.t);
    for (const key of ["actions", "tags"]) joined[key] = [...new Set(parts.flatMap((part) => part[key] || []))];
    joined.inbound_type = parts.find((part) => part.inbound_type)?.inbound_type ?? null;
    Object.assign(joined, { start_t: parts[0].start_t, start_frame: parts[0].start_frame, end_t: parts.at(-1).end_t, end_frame: parts.at(-1).end_frame });
    outcome(joined);
    return joined;
  }

  function change(plays, index, id, body) {
    const old = plays[index], touched = [];
    const from = body.start_t === undefined ? old.start_t : Math.max(body.start_t, plays[0].start_t);
    const to = body.end_t === undefined ? old.end_t : Math.min(body.end_t, Math.max(...plays.map((play) => play.end_t)));
    if (to - from < 2 * SHORT_S) refuse("the play would be too short");
    let changed = old, all = plays;
    if (Math.abs(from - old.start_t) > 0.02 || Math.abs(to - old.end_t) > 0.02) {
      const own = without(old, ["players", "ball", "holders", "actions", "tags", "start_t", "end_t", "start_frame", "end_frame", "outcome", "points", ...TIMED]);
      changed = { ...join(plays.map((play) => cut(play, from, to + 0.001)).filter(Boolean)), ...own };
      const others = [];
      let extra = 0;
      plays.forEach((play, at) => {
        if (at === index) return;
        let bits = [cut(play, play.start_t, from), cut(play, to + 0.001, play.end_t + 1)].filter((bit) => bit && bit.end_t - bit.start_t >= SHORT_S);
        // a neighbour gets what this play gave up
        if (play.start_t < from - 0.001 && at === index - 1 && old.start_t < from && old.start_t - play.end_t < TOUCH_S) {
          bits = [join([play, cut(old, old.start_t, from)].filter(Boolean))];
        }
        if (at === index + 1 && old.end_t > to && play.start_t - old.end_t < TOUCH_S) {
          bits = [join([cut(old, to + 0.001, old.end_t + 1), play].filter(Boolean))];
        }
        bits.forEach((bit, part) => {
          if (bit.start_t !== play.start_t || bit.end_t !== play.end_t) {
            for (const key of ["id", "team_in_possession", "play_name", "saved"]) if (key in play) bit[key] = play[key];
            if (part) bit.id = `${id}-${extra++}`;
            outcome(bit);
            touched.push(bit);
          }
          others.push(bit);
        });
      });
      all = [...others, changed];
    }
    if (body.team !== undefined) changed.team_in_possession = body.team;
    if (body.outcome !== undefined) {
      changed.outcome = body.outcome;
      changed.points = body.outcome.endsWith("PT_MADE") ? Number(body.outcome[0]) : body.outcome === "FT_MADE" ? 1 : 0;
    }
    return [all, [changed, ...touched]];
  }

  function play(result, { id, target, body }) {
    const plays = sorted(result.plays, (each) => each.start_t);
    const index = plays.findIndex((each) => each.id === target);
    if (index < 0) refuse("not found");
    let all, edited = [];
    if (body.action === "delete") all = plays.filter((_, at) => at !== index);
    else if (body.action === "split") {
      const old = plays[index], time = body.t ?? -1;
      if (!(old.start_t + SHORT_S <= time && time <= old.end_t - SHORT_S)) refuse("too close to the start or end of the play");
      const one = cut(old, old.start_t, time);
      const two = { ...without(cut(old, time, old.end_t + 1), ["saved", "play_name"]), id: `${id}-0`, inbound_type: null };
      edited = [one, two];
      edited.forEach(outcome);
      all = plays.toSpliced(index, 1, one, two);
    } else if (body.action === "change") [all, edited] = change(plays, index, id, body);
    else {
      const other = body.action === "merge_next" ? index + 1 : index - 1;
      if (other < 0 || other >= plays.length) refuse("no play there");
      const first = Math.min(index, other);
      edited = [{ ...join([plays[first], plays[first + 1]]), id: target }];
      all = plays.toSpliced(first, 2, ...edited);
    }
    for (const each of edited) each.edited = true;
    result.plays = sorted(all, (each) => each.start_t);
    result.plays.forEach((each, at) => { each.index = at; });
    return body.action === "delete" ? "" : target;
  }

  /* ------------------------------------------------------ all edits of a quarter */
  const DO = { add, patch, remove, answer, play };

  // a copy that edits may change; the rows' own lists are never changed in place
  const copy = (result) => ({
    ...result,
    ...Object.fromEntries(["events", "tracks", "plays"].map((key) => [key, (result[key] || []).map((row) => ({ ...row }))])),
  });

  /* The result with the edits done in their order. Edits that no longer fit, for
   * example to an event somebody deleted, are left out and named in `skipped`.
   * `changes` tells what each of the others did. */
  function replay(base, edits, fps = 30) {
    const result = copy(base), skipped = new Map(), changes = new Map();
    for (const edit of edits) {
      try {
        const clean = check(edit);
        if (clean.kind === "play" && !base.plays) continue;        // counting only
        const before = clean.kind === "play" ? result.plays.find((play) => play.id === clean.target) : result.events.find((event) => event.id === clean.target);
        const was = before && { ...before };
        const play = DO[clean.kind](result, clean, fps);
        changes.set(edit.id, { before: was, play, after: result.events.filter((event) => event.id === clean.target || event.id === edit.id || event.id.startsWith(`${edit.id}-`)).map((event) => ({ ...event })) });
      } catch (error) {
        if (!(error instanceof EditError)) throw error;
        skipped.set(edit.id, error.message);
      }
    }
    return { result, skipped, changes };
  }

  /* ----------------------------------------------------------- box scores */
  const COUNTED = ["PTS", "FGM", "FGA", "twoPM", "twoPA", "threePM", "threePA", "FTM", "FTA", "REB", "OREB", "DREB", "AST", "STL", "BLK", "TO", "PF"];
  const SHOTS = ["shot_made", "shot_missed", "free_throw_made", "free_throw_missed"];
  const COUNTS = { assist: "AST", steal: "STL", block: "BLK", turnover: "TO", foul: "PF" };
  const wentIn = (event) => ("made" in event ? !!event.made : event.type.endsWith("made"));
  const shotKind = (event) => event.shot_type || (event.type.includes("free_throw") ? "ft" : "2pt");
  const shotPoints = (event) => event.points || (!wentIn(event) ? 0 : { ft: 1, "3pt": 3 }[shotKind(event)] || 2);
  const longestSeen = (tracks) => Math.max(0, ...tracks.map((track) => track.seconds || 0));

  // in the box score without a single stat; the same rule as in_box on the server
  const inBox = (track, longest) => {
    if (!SIDES.includes(track.team)) return false;
    if (track.listed != null) return !!track.listed;
    const seconds = track.seconds || 0;
    return seconds >= 0.2 * longest || (track.jersey_number != null && (track.jersey_confidence ?? 1) >= 0.6 && seconds >= 20);
  };

  // a rebound or turnover of the team and of no player (FIBA), not one still to be named
  const ofTeam = (event) => ["rebound", "turnover"].includes(event.type) && event.detail === `team ${event.type}` && event.track_id == null && !event.player_id;

  function boxScore(result) {
    const { events, tracks } = result, rows = new Map(), rowOf = new Map();
    const trackOf = new Map(tracks.map((track) => [track.track_id, track]));
    const rowFor = (id, team, whole = false) => {
      const track = id != null ? trackOf.get(id) : null, side = team || track?.team || "home";
      const key = id != null ? `track:${id}` : `${whole ? "team" : "unassigned"}:${team || "home"}`;
      if (!rows.has(key)) {
        const jersey = id != null ? track?.jersey_number ?? null : null;
        rows.set(key, {
          player_id: track?.player_id || key, jersey_number: jersey, team: side, is_captain: false,
          name: id == null ? (whole ? "Team" : "Unassigned") : track?.name || (jersey !== null ? `#${jersey}` : `Player #${id}`),
          seconds_played: track?.seconds ?? 0, ...Object.fromEntries(COUNTED.map((stat) => [stat, 0])), plus_minus: null,
        });
      }
      if (id != null) rowOf.set(id, rows.get(key));
      return rows.get(key);
    };
    const longest = longestSeen(tracks);
    for (const track of tracks) if (inBox(track, longest)) rowFor(track.track_id, track.team);

    for (const event of events) {
      const type = event.type || "";
      if (SHOTS.includes(type)) {
        const row = rowFor(event.track_id, event.team), made = wentIn(event), points = shotPoints(event), kind = shotKind(event);
        const [tried, scored] = { ft: ["FTA", "FTM"], "3pt": ["threePA", "threePM"] }[kind] || ["twoPA", "twoPM"];
        row.PTS += made ? points : 0;
        row[tried] += 1;
        row[scored] += Number(made);
        if (kind !== "ft") { row.FGA += 1; row.FGM += Number(made); }
        if (made && points >= 2 && event.assisted_by_track != null) rowFor(event.assisted_by_track, event.team).AST += 1;
      } else if (type === "rebound") {
        const row = rowFor(event.track_id, event.team, ofTeam(event));
        row.REB += 1;
        row[event.rebound_type === "offensive" ? "OREB" : "DREB"] += 1;
      } else if (COUNTS[type]) rowFor(event.track_id, event.team, ofTeam(event))[COUNTS[type]] += 1;
    }
    plusMinus(events, tracks, rowOf);
    const box = finish(result.job_id, [...rows.values()], result.team_names || {});
    box.unassigned = {
      events_without_track: events.filter((event) => event.track_id == null && event.type !== "check" && !ofTeam(event)).length,
      unmapped_tracks: box.players.filter((each) => each.player_id.startsWith("track:")).length,
    };
    return box;
  }

  const ON_COURT = 5;
  function plusMinus(events, tracks, rowOf) {
    const longest = longestSeen(tracks), onCourt = fivesOnCourt(tracks, events);
    for (const side of SIDES) {
      const team = tracks.filter((track) => track.team === side);
      if (onCourt[side]) { plusMinusOfFives(events, team, rowOf, onCourt[side], side); continue; }
      const regular = team.filter((track) => (track.seconds || 0) >= 0.2 * longest);
      const dated = team.filter((track) => track.seen?.length && (track.seconds || 0) >= 3);
      const timed = dated.length > 0 && regular.every((track) => track.seen?.length);
      const rowsOf = (some) => new Set(some.map((track) => rowOf.get(track.track_id)).filter(Boolean));
      if (!regular.length || (!timed && regular.length > ON_COURT)) continue;
      for (const row of rowsOf(team.filter((track) => !track.added))) row.plus_minus = 0;
      for (const event of events) {
        const points = basketPoints(event);
        if (!points || !SIDES.includes(event.team)) continue;
        let on = regular;
        if (timed && dated.length > ON_COURT) {
          const at = event.t || 0;
          const away = ({ seen }) => {
            const gap = Math.min(...seen.map(([start, end]) => Math.max(start - at, at - end, 0)));
            const before = seen.map(([, end]) => end).filter((end) => end <= at), after = seen.map(([start]) => start).filter((start) => start >= at);
            return gap && before.length && after.length && Math.min(...after) - Math.max(...before) < 45 ? 0.05 * gap : gap;
          };
          on = sorted(dated.map((track, position) => [away(track), -track.seconds, position]), (row) => row)
            .slice(0, ON_COURT).filter(([gap]) => gap <= 60).map(([, , position]) => dated[position]);
        }
        for (const row of rowsOf(on)) row.plus_minus += event.team === side ? points : -points;
      }
    }
  }
  // the same count as in the table of the fives; without a number, or added by hand: not known
  function plusMinusOfFives(events, team, rowOf, stints, side) {
    const ofNumber = new Map();
    for (const track of team) {
      const row = rowOf.get(track.track_id);
      if (!row || track.jersey_number == null || track.added) continue;
      if (!ofNumber.has(track.jersey_number)) ofNumber.set(track.jersey_number, new Set());
      ofNumber.get(track.jersey_number).add(row);
    }
    for (const rows of ofNumber.values()) for (const row of rows) row.plus_minus = 0;
    for (const event of events) {
      const points = basketPoints(event);
      if (!points || !SIDES.includes(event.team)) continue;
      for (const number of stints[stintAt(stints, tenths(event.t || 0))].numbers) {
        for (const row of ofNumber.get(number) || []) row.plus_minus += event.team === side ? points : -points;
      }
    }
  }
  const basketPoints = (event) => (SHOTS.includes(event.type) && wentIn(event) ? shotPoints(event) : 0);

  /* ------------------------------------------- which five were on court together
   * The same as backend/pipeline/fives.py, where it is explained; both must give the
   * same, so everything is counted in whole tenths of a second. */
  const SEEN_TENTHS = 30, MOST_PLAYERS = 12, CHANGE_COST = 160, SHORT_TENTHS = 100, RESTARTS = ["inbound", "jump_ball"];
  const tenths = (seconds) => Math.trunc(Number(seconds) * 10 + 0.5);
  const waysFound = new Map();                   // the way only depends on who was seen when

  function fivesOf(size, from = 0, chosen = []) {
    if (chosen.length === ON_COURT) return [chosen];
    const out = [];
    for (let place = from; place < size; place++) out.push(...fivesOf(size, place + 1, [...chosen, place]));
    return out;
  }
  function bestWay(players, length) {
    const key = JSON.stringify([players, length]);
    if (waysFound.has(key)) return waysFound.get(key);
    const seconds = Math.ceil(length / 10), seen = players.map(() => new Int32Array(seconds));
    players.forEach((spans, place) => {
      for (const [start, end] of spans) {
        for (let second = Math.floor(start / 10); second < Math.min(Math.floor(end / 10) + 1, seconds); second++) {
          seen[place][second] = Math.min(seen[place][second] + Math.min(end, second * 10 + 10) - Math.max(start, second * 10), 10);
        }
      }
    });
    const choices = fivesOf(players.length), many = choices.length;
    const cost = choices.map((after) => Int32Array.from(choices, (before) => CHANGE_COST * after.filter((place) => !before.includes(place)).length));
    const gain = (choice, second) => choices[choice].reduce((sum, place) => sum + seen[place][second], 0);
    let best = Int32Array.from(choices, (_, choice) => gain(choice, 0));
    const back = [new Int32Array(many)];
    for (let second = 1; second < seconds; second++) {
      const next = new Int32Array(many), from = new Int32Array(many);
      for (let after = 0; after < many; after++) {
        let top = -Infinity, at = 0;
        for (let before = 0; before < many; before++) {
          const value = best[before] - cost[after][before];
          if (value > top) { top = value; at = before; }
        }
        next[after] = top + gain(after, second);
        from[after] = at;
      }
      best = next;
      back.push(from);
    }
    let at = best.reduce((top, value, choice) => (value > best[top] ? choice : top), 0);
    const out = [];
    for (let second = seconds - 1; second >= 0; second--) {
      if (out.length && out[0].choice === at) out[0].start = second * 10;
      else out.unshift({ start: second * 10, end: out.length ? out[0].start : length, choice: at });
      at = back[second][at];
    }
    const way = out.map(({ start, end, choice }) => ({ start, end, five: choices[choice] }));
    if (waysFound.size > 60) waysFound.clear();
    waysFound.set(key, way);
    return way;
  }
  function joinSteps(way) {
    const stints = way.map((stint) => ({ ...stint }));
    while (stints.length > 1) {
      const lengths = stints.map(({ start, end }) => end - start), shortest = Math.min(...lengths), at = lengths.indexOf(shortest);
      if (shortest >= SHORT_TENTHS) break;
      const [{ start, end }] = stints.splice(at, 1);
      if (at < stints.length) stints[at].start = start;
      else stints[at - 1].end = end;
      if (at > 0 && at < stints.length && stints[at - 1].five.join() === stints[at].five.join()) stints[at - 1].end = stints.splice(at, 1)[0].end;
    }
    return stints;
  }
  function placeChanges(stints, players, stops) {
    stints.slice(1).forEach((after, index) => {
      const before = stints[index];
      let change = after.start;
      const gone = before.five.filter((place) => !after.five.includes(place)).flatMap((place) => players[place]).filter(([start]) => start < change).map(([, end]) => Math.min(end, change));
      const there = after.five.filter((place) => !before.five.includes(place)).flatMap((place) => players[place]).filter(([, end]) => end > change).map(([start]) => Math.max(start, change));
      const first = Math.max(gone.length ? Math.max(...gone) : change, before.start), last = Math.min(there.length ? Math.min(...there) : change, after.end);
      if (first < last) {
        const inside = sorted(stops.filter(([, at]) => first <= at && at <= last), (stop) => stop);
        change = inside.length ? inside.at(-1)[1] : Math.floor((first + last) / 2);
      }
      before.end = after.start = change;
    });
  }
  /* { home: [{ start, end, numbers }], away }, null for a side where it can't be told */
  function fivesOnCourt(tracks, events) {
    const spans = new Map(tracks.map((track) => [track, (track.seen || []).map((span) => span.map(tenths))]));
    const length = Math.max(0, ...[...spans.values()].flat().map(([, end]) => end)), longest = longestSeen(tracks);
    const stops = events.filter(({ type }) => RESTARTS.includes(type) || type === "foul").map(({ type, t }) => [Number(RESTARTS.includes(type)), tenths(t || 0)]);
    return Object.fromEntries(SIDES.map((side) => {
      const team = tracks.filter((track) => track.team === side && !track.added), numbers = new Map();
      const unknown = team.some((track) => !spans.get(track).length && (track.seconds || 0) >= 0.2 * longest);
      for (const track of team) if (track.jersey_number != null) numbers.set(track.jersey_number, [...(numbers.get(track.jersey_number) || []), ...spans.get(track)]);
      const known = [...numbers].map(([number, own]) => [-total(own.map(([start, end]) => end - start)), number]).filter(([seen]) => -seen >= SEEN_TENTHS);
      const names = sorted(known, (row) => row).slice(0, MOST_PLAYERS).map(([, number]) => number).sort((one, two) => one - two);
      if (unknown || names.length < ON_COURT) return [side, null];
      const players = names.map((number) => numbers.get(number)), stints = joinSteps(bestWay(players, length));
      placeChanges(stints, players, stops);
      return [side, stints.filter(({ start, end }) => end > start).map(({ start, end, five }) => ({ start, end, numbers: five.map((place) => names[place]) }))];
    }));
  }
  const stintAt = (stints, moment) => { const at = stints.findIndex(({ end }) => moment < end); return at < 0 ? stints.length - 1 : at; };

  function finish(jobId, rows, names) {
    const share = (made, tried) => (tried ? round((made / tried) * 100, 1) : 0);
    for (const row of rows) {
      Object.assign(row, {
        FG_PCT: share(row.FGM, row.FGA), threeP_PCT: share(row.threePM, row.threePA), FT_PCT: share(row.FTM, row.FTA),
        EFG_PCT: share(row.FGM + 0.5 * row.threePM, row.FGA), TS_PCT: share(row.PTS, 2 * (row.FGA + 0.44 * row.FTA)),
      });
    }
    const players = sorted(rows, (row) => [Number(row.team !== "home"), -row.PTS, -row.REB, row.name]);
    const sides = SIDES.map((side) => {
      const sums = Object.fromEntries(COUNTED.map((stat) => [stat, total(players.filter((row) => row.team === side).map((row) => row[stat]))]));
      return { team: side, name: names[side] ?? side, ...sums, FG_PCT: share(sums.FGM, sums.FGA) };
    });
    // as the server hands it out: by team and shirt number
    const shown = sorted(players, (row) => [Number(row.team !== "home"), Number(row.jersey_number === null), row.jersey_number || 0]);
    return { job_id: jobId, players: shown, teams: sides, unassigned: {} };
  }

  /* ----------------------------------------------------------- whole games */
  const PLAIN = (names) => !names?.home || !names?.away || (names.home === "Home" && names.away === "Away");
  const colour = (hex) => { const parts = [1, 3, 5].map((start) => parseInt(String(hex).slice(start, start + 2), 16)); return parts.some(Number.isNaN) ? null : parts; };
  const shirts = (result) => Object.fromEntries(result.tracks.filter((track) => track.team && colour(track.color_hex)).map((track) => [track.team, colour(track.color_hex)]));
  const far = (one, two) => Math.hypot(...one.map((value, index) => value - two[index]));

  // which quarters have home and away the other way round than the first one
  function turned(results) {
    let first = null;
    return results.map((result) => {
      const now = shirts(result), both = Object.keys(now).length === 2;
      if (!first && both) first = now;
      return !!first && both && far(first.home, now.away) + far(first.away, now.home) < far(first.home, now.home) + far(first.away, now.away);
    });
  }

  /* `results`: the quarters with their edits done. */
  function game(jobId, results) {
    const turn = turned(results), named = results.findIndex((result) => !PLAIN(result.team_names));
    let names = { home: "Home", away: "Away" };
    if (named >= 0) {
      const { home, away } = results[named].team_names;
      names = turn[named] ? { home: away, away: home } : { home, away };
    }
    const rows = new Map(), points = [];
    results.forEach((result, quarter) => {
      const box = boxScore(result), sums = box.teams.map((side) => side.PTS);
      points.push(turn[quarter] ? sums.reverse() : sums);
      // merged in the order the server builds them
      for (const own of sorted(box.players, (row) => [Number(row.team !== "home"), -row.PTS, -row.REB, row.name])) {
        if (turn[quarter]) {
          own.team = own.team === "home" ? "away" : "home";
          own.player_id = own.player_id.replace(/^(unassigned|team):.*/, `$1:${own.team}`);
        }
        const { player_id: id, jersey_number: jersey } = own, known = !/^(track|unassigned):/.test(id);
        const key = known || id.startsWith("unassigned:") ? [own.team, id] : jersey !== null ? [own.team, jersey] : [quarter, id];
        const row = rows.get(key.join("\n"));
        if (!row) { rows.set(key.join("\n"), { ...own, player_id: known ? id : `game:${key.join("-")}` }); continue; }
        for (const stat of [...COUNTED, "seconds_played"]) row[stat] += own[stat];
        row.plus_minus = row.plus_minus === null || own.plus_minus === null ? null : row.plus_minus + own.plus_minus;
        if (row.name === `#${jersey}`) row.name = own.name;
      }
    });
    return { box: finish(jobId, [...rows.values()], names), names, points };
  }

  /* --------------------------------------------------------------- the CSV */
  function csv(box) {
    const HEAD = ["Team", "Player", "#", "PTS", "FGM", "FGA", "FG%", "2PM", "2PA", "3PM", "3PA", "3P%", "FTM", "FTA", "FT%",
      "OREB", "DREB", "REB", "AST", "STL", "BLK", "TO", "PF", "eFG%", "TS%", "+/-", "MIN"];
    const share = (made, tried) => (tried ? round((100 * made) / tried, 1).toFixed(1) : "-");
    const stats = (row) => [row.PTS, row.FGM, row.FGA, share(row.FGM, row.FGA), row.twoPM, row.twoPA, row.threePM, row.threePA,
      share(row.threePM, row.threePA), row.FTM, row.FTA, share(row.FTM, row.FTA), row.OREB, row.DREB, row.REB, row.AST, row.STL,
      row.BLK, row.TO, row.PF, share(row.FGM + 0.5 * row.threePM, row.FGA), share(row.PTS, 2 * (row.FGA + 0.44 * row.FTA))];
    const names = Object.fromEntries(box.teams.map((side) => [side.team, side.name]));
    const lines = [HEAD,
      ...box.players.map((row) => [names[row.team] ?? row.team, row.name, row.jersey_number ?? "", ...stats(row), row.plus_minus ?? "-", round(row.seconds_played / 60, 1).toFixed(1)]),
      ...box.teams.map((side) => [side.name, "TEAM TOTAL", "", ...stats(side), "", ""])];
    const cell = (value) => (/[",\r\n]/.test(value) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
    return `\ufeff${lines.map((line) => `${line.map(cell).join(",")}\r\n`).join("")}`;
  }

  globalThis.CourtEdits = { EditError, check, replay, named, boxScore, fivesOnCourt, turned, game, csv, round };
})();
