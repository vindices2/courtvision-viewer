/* "Team stats" over some of a team's games only: the same sums as on the server (pipeline/fives.py, styles.py),
 * added up from what each game holds. A game is known by its day and the other team. */
const ZONES = ["key", "mid", "three"], SUMS = ["seconds", "points", "against", "plus_minus", "possessions", "defended"];
const STEADY = 100, ENOUGH_SHOTS = 20, ENOUGH_BALLS = 20, SPREAD = 0.9, SURE = 1.6449;   // 1.6449: nine cases of ten
const gameKey = (date, against) => `${date || ""} ${against}`;
const tenth = (value) => Math.round(value * 10) / 10;
const whole = (value) => (Math.abs(value % 1) === 0.5 ? 2 * Math.round(value / 2) : Math.round(value));   // a half goes to the even number, as on the server
const pairs = (list) => list.reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);

/* The games of a team, the latest first. */
function gamesOf(team) {
  const games = new Map();
  for (const { date, against } of Object.values(team.played)) games.set(gameKey(date, against), { key: gameKey(date, against), date, against });
  return [...games.values()].sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.against.localeCompare(b.against));
}

function rate(rows) {
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0), balls = sum("possessions") + sum("defended");
  const usual = balls ? (sum("points") + sum("against")) / balls : 0;
  const side = (points, own) => (points + STEADY * usual) / (own + STEADY);
  for (const row of rows) row.rating = balls ? tenth(100 * (side(row.points, row.possessions) - side(row.against, row.defended))) : null;
  const first = (row) => row.rating ?? row.plus_minus;
  return rows.sort((a, b) => first(b) - first(a) || b.plus_minus - a.plus_minus || b.seconds - a.seconds);
}

function styleOf(row) {
  const taken = ZONES.map((zone) => row[zone][0]), total = taken.reduce((a, b) => a + b), most = Math.max(...taken);
  if (total < ENOUGH_SHOTS) return null;
  return 2 * most < total || taken.filter((one) => one === most).length > 1 ? "mixed" : ["inside", "mid_range", "outside"][taken.indexOf(most)];
}

function defences(fives) {
  const rows = ["zone", "man", "unsure"].map((defence) => {
    const [balls, points] = pairs(fives.map((five) => five.versus[defence])), error = (100 * SPREAD) / Math.sqrt(Math.max(balls, 1));
    return { defence, possessions: balls, points, scored: balls ? whole((100 * points) / balls) : null, margin: whole(SURE * error), error };
  });
  const [zone, man] = rows, enough = Math.min(zone.possessions, man.possessions) >= ENOUGH_BALLS;
  const differ = enough && Math.abs(zone.scored - man.scored) > SURE * Math.hypot(zone.error, man.error);
  for (const row of rows) delete row.error;
  return { rows, enough, differ };
}

/* The team with only the games that are not in "off". */
function without(team, off) {
  if (!off?.size) return team;
  const played = Object.fromEntries(Object.entries(team.played).filter(([, { date, against }]) => !off.has(gameKey(date, against))));
  const here = new Set(), quarters = new Set(), met = team.fives.some((five) => five.versus), rated = team.fives.some((five) => "rating" in five);
  let fives = team.fives.flatMap((five) => {
    const games = five.games.filter((game) => !off.has(gameKey(game.date, game.opponent)));
    if (!games.length) return [];
    const row = { ...five, games, clock: games.every((game) => game.clock) };
    for (const key of SUMS) row[key] = tenth(games.reduce((sum, game) => sum + game[key], 0));
    if (met) row.versus = Object.fromEntries(Object.keys(five.versus).map((name) => [name, pairs(games.map((game) => game.versus[name]))]));
    for (const game of games) for (const quarter of game.quarters) quarters.add(`${gameKey(game.date, game.opponent)} ${quarter}`);
    for (const player of five.players) here.add(player);
    return [row];
  });
  if (rated) fives = rate(fives);
  const players = team.styles.players.flatMap((one) => {
    const kept = Object.entries(one.quarters).filter(([at]) => at in played).map(([, zones]) => zones);
    const row = { ...one, spots: one.spots.filter((spot) => spot[5] in played) };
    for (const zone of ZONES) row[zone] = pairs(kept.map((zones) => zones[zone]));
    if (!ZONES.some((zone) => row[zone][0])) return [];
    if ("style" in one) row.style = styleOf(row);
    here.add(one.player);
    return [row];
  });
  return { ...team, played, fives, here, quarters: quarters.size, games: gamesOf({ played }).length,
    left_out: team.left_out?.filter(({ date, against }) => !off.has(gameKey(date, against))),
    styles: { ...team.styles, players, ...(met ? { defences: defences(fives) } : {}) } };
}
window.someGames = { gamesOf, without };
