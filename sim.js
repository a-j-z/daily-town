// Runs bot matches and reports results by strategy: npm run sim
// Add -- 1000 50 to run 1000 matches starting from seed 50.
import { CONFIG } from "./js/config.js";
import { newMatch, playDay, resolveDay, standings } from "./js/match.js";

const count = Number(process.argv[2]) || 200;
const firstSeed = Number(process.argv[3]) || 1;
const lineup = [CONFIG.extraBot, ...CONFIG.bots];   // a bot takes my seat too

function run(seed) {
  let match = newMatch(seed, lineup);
  const orders = [], reports = [];
  while (!match.over) {
    const day = playDay(match);
    orders.push(day.orders);
    reports.push(day.reports);
    match = day.match;
  }
  return { match, orders, reports };
}

// The seed and the orders alone must rebuild the same match.
function replays(seed, played) {
  let match = newMatch(seed, lineup);
  for (const day of played.orders) match = resolveDay(match, day).match;
  return JSON.stringify(match) === JSON.stringify(played.match)
    && JSON.stringify(run(seed).match) === JSON.stringify(played.match);
}

const times = [], totals = {};
let first, identical = true;
for (let seed = firstSeed; seed < firstSeed + count; seed++) {
  const start = performance.now();
  const played = run(seed);
  times.push(performance.now() - start);
  const rows = standings(played.match);
  if (seed === firstSeed) first = rows;
  if (seed < firstSeed + 20) identical &&= replays(seed, played);
  const winners = rows.filter(r => r.place === 1).length;
  for (const row of rows) {
    const t = totals[row.strategy] ||= { seats: 0, wins: 0, place: 0, feat: 0, army: 0, population: 0, loot: 0, taken: 0, lost: 0, spies: 0, artifacts: 0, score: 0, defense: 0, three: 0, four: 0, might: 0, earned: 0 };
    t.seats++;
    for (const day of played.reports) {
      const r = day[row.seat];
      t.lost += r.army.soldiers.fell + r.army.soldiers.fellAway;
      t.spies += r.scouted.length;
      for (const res of r.resources) { t.loot += res.brought; t.taken += res.taken; }
    }
    if (row.place === 1) t.wins += 1 / winners;   // a shared win is split
    for (const key of ["place", "score", "feat", "artifacts", "defense", "army", "population"]) t[key] += row[key];
    t.three += row.feat >= 3;
    t.four += row.feat >= 4;
    t.might += row.might;
    t.earned += played.match.towns[row.seat].state.battle;
  }
}

const average = times.reduce((a, b) => a + b, 0) / times.length;
console.log(`${count} matches from seed ${firstSeed}`);
console.log(`Time per match: ${average.toFixed(1)} ms average, ${Math.max(...times).toFixed(1)} ms slowest`);
console.log(`Replays identically: ${identical ? "yes" : "NO"} (checked ${Math.min(20, count)} matches)`);
console.log("\nBy strategy (averages per seat):");
console.table(Object.fromEntries(Object.entries(totals).map(([name, t]) => [name, {
  "win %": +(100 * t.wins / t.seats).toFixed(1),
  place: +(t.place / t.seats).toFixed(2),
  points: +(t.score / t.seats).toFixed(2),
  "Feat stages": +(t.feat / t.seats).toFixed(2),
  "stage 3+ %": Math.round(100 * t.three / t.seats),
  "stage 4+ %": Math.round(100 * t.four / t.seats),
  artifacts: +(t.artifacts / t.seats).toFixed(2),
  "battle pts": Math.round(t.earned / t.seats),
  "from battle": +(t.might / t.seats).toFixed(2),
  defense: Math.round(t.defense / t.seats),
  army: Math.round(t.army / t.seats),
  population: +(t.population / t.seats).toFixed(1),
  "loot home": Math.round(t.loot / t.seats),
  "taken from": Math.round(t.taken / t.seats),
  "killed": +(t.lost / t.seats).toFixed(1),
  "scout reports": +(t.spies / t.seats).toFixed(1)
}])));
console.log(`Standings for seed ${firstSeed}:`);
console.table(first.map(({ place, alias, strategy, score, feat, artifacts, might, defense, population, resources }) =>
  ({ place, alias, strategy, score, feat, artifacts, might, defense, population, resources })));
if (!identical) process.exitCode = 1;
