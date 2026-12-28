// Game rules and town layout. No screen code, so it also runs in Node.
import { CONFIG } from "./config.js";
import { travelDays } from "./map.js";

// ---------- Names and town layout (grid column, row) ----------
const TYPES = {
  townCenter: { name: "Town center" },
  storage:    { name: "Storage" },
  barracks:   { name: "Barracks" },
  featSite:   { name: "The Feat" },
  woodcutter: { name: "Woodcutter", makes: "wood" },
  quarry:     { name: "Quarry",     makes: "stone" },
  farm:       { name: "Farm",       makes: "grain" }
};
export const TILES = [
  ["farm1", "farm", 2, 1],
  ["quarry1", "quarry", 1, 2], ["townCenter", "townCenter", 2, 2], ["storage", "storage", 3, 2], ["woodcutter1", "woodcutter", 4, 2],
  ["woodcutter2", "woodcutter", 1, 3], ["barracks", "barracks", 2, 3], ["featSite", "featSite", 3, 3], ["quarry2", "quarry", 4, 3],
  ["farm2", "farm", 3, 4]
].map(([id, type, col, row]) => ({ id, type, col, row, ...TYPES[type] }));
const SIDES = { farm1: "North", farm2: "South", quarry1: "West", quarry2: "East", woodcutter1: "East", woodcutter2: "West" };
TILES.forEach(t => { if (SIDES[t.id]) t.name = `${SIDES[t.id]} ${t.name.toLowerCase()}`; });

// ---------- Game rules (no screen code) ----------
export function newState() {
  const s = CONFIG.start;
  return {
    day: s.day,
    resources: { wood: s.resource, stone: s.resource, grain: s.resource },
    levels: Object.fromEntries(TILES.map(t => [t.id, isFeat(t) ? s.featLevel : s.buildingLevel])),
    featDays: [],
    soldiers: s.soldiers,   // the ones at home
    armies: [],             // the ones marching: {to, soldiers, intent, sent, arrive, home, loot}
    over: false
  };
}

export const produced = level => level ? CONFIG.production.base + CONFIG.production.perLevel * (level - 1) : 0;
export const storageCap = level => CONFIG.storage.base + CONFIG.storage.perLevel * (level - 1);
export const times = (cost, n) => Object.fromEntries(Object.entries(cost).map(([r, c]) => [r, c * n]));
export const population = levels => Object.values(levels).reduce((sum, level) => sum + level, 0);
export const away = state => state.armies.reduce((sum, a) => sum + a.soldiers, 0);
export const armySize = state => state.soldiers + away(state);
export const protectedAmount = level => CONFIG.protected.base + CONFIG.protected.perStorageLevel * (level - 1);

export const typeOf = id => TILES.find(t => t.id === id);
export const isFeat = t => t.type === "featSite";
export const unit = t => isFeat(t) ? "stage" : "level";
export const maxLevel = t => isFeat(t) ? CONFIG.featStages.length : t.makes ? CONFIG.maxLevel.field
  : t.type === "townCenter" ? CONFIG.maxLevel.townCenter
  : CONFIG.maxLevel.townCenter + CONFIG.levelsAboveTownCenter;
export const soldierCost = level => Object.fromEntries(Object.entries(CONFIG.soldier.cost)
  .map(([r, n]) => [r, Math.round(n * (1 - CONFIG.soldier.barracksDiscount * (level - 1)))]));
export const upgradeCost = (t, level) => isFeat(t) ? CONFIG.featStages[level] || {} : Object.fromEntries(Object.entries(
  CONFIG.upgradeCost[t.type === "townCenter" ? "townCenter" : "standard"]).map(([r, n]) => [r, Math.round(n + level * level * n * CONFIG.costWeight)]));

// Each entry in orders.upgrades is one level, so a building can appear more than once.
export const queued = (orders, id) => orders.upgrades.filter(x => x === id).length;
export const staged = orders => [...new Set(orders.upgrades)];
export function totalCost(t, from, to) {
  const sum = {};
  for (let level = from; level < to; level++)
    Object.entries(upgradeCost(t, level)).forEach(([r, n]) => sum[r] = (sum[r] || 0) + n);
  return sum;
}

// What is left to spend after today's orders.
export function available(state, orders) {
  const left = { ...state.resources };
  staged(orders).forEach(id => {
    const from = state.levels[id];
    Object.entries(totalCost(typeOf(id), from, from + queued(orders, id))).forEach(([r, n]) => left[r] -= n);
  });
  Object.entries(soldierCost(state.levels.barracks)).forEach(([r, n]) => left[r] -= n * orders.train);
  return left;
}

// Cost of the next level, and why it can't be ordered (null if it can).
export function checkUpgrade(state, orders, id) {
  const t = typeOf(id), level = state.levels[id] + queued(orders, id);
  const cost = upgradeCost(t, level), left = available(state, orders);
  const limit = state.levels.townCenter + CONFIG.levelsAboveTownCenter;
  const cap = storageCap(state.levels.storage);
  const short = Object.entries(cost).filter(([r, n]) => n > left[r]).map(([r, n]) => `${n - left[r]} more ${r}`);
  const maxed = level >= maxLevel(t);
  let reason = null;
  if (state.over) reason = "The game is over.";
  else if (maxed) reason = "Already at the highest level.";
  else if (t.type !== "townCenter" && level >= limit) reason = queued(orders, "townCenter")
    ? `Level ${limit} is the limit until your town center upgrade finishes.`
    : `Upgrade the town center first. It limits this to level ${limit}.`;
  else if (Object.values(cost).some(n => n > cap)) reason = `This costs more than storage can hold (${cap}). Upgrade storage first.`;
  else if (short.length) reason = `You need ${short.join(" and ")}.`;
  return { cost, reason, maxed };
}

// Cost of one soldier, and why `count` soldiers can't be ordered (null if they can).
export function checkTrain(state, orders, count = 1) {
  const cost = soldierCost(state.levels.barracks), left = available(state, orders);
  const short = Object.entries(cost).filter(([r, n]) => n * count > left[r]).map(([r, n]) => `${n * count - left[r]} more ${r}`);
  const reason = state.over ? "The game is over." : short.length ? `You need ${short.join(" and ")}.` : null;
  return { cost, reason };
}

// How many soldiers at home aren't already ordered to march somewhere else.
// Soldiers trained today can't march until tomorrow.
export const freeToSend = (state, orders, to) => state.soldiers
  - (orders.march || []).filter(m => m.to !== to).reduce((sum, m) => sum + m.soldiers, 0);

// The days an army sent today would reach a site and get home again.
export function trip(state, to) {
  const days = travelDays(state.site, to);
  return { days, arrive: state.day + days, home: state.day + 2 * days };
}

// One town's day, in two halves so that armies can fight in between.
// First half: pay for orders, upgrades and training finish, armies leave. The old state is left unchanged.
export function startDay(state, orders) {
  const next = JSON.parse(JSON.stringify(state));
  const accepted = { upgrades: [], train: 0, march: [] };
  orders.upgrades.forEach(id => {
    if (!checkUpgrade(state, accepted, id).reason) accepted.upgrades.push(id);
  });
  for (let i = 0; i < orders.train; i++)
    if (!checkTrain(state, accepted).reason) accepted.train++;
  const paid = available(state, accepted);
  const finished = staged(accepted).map(id => {
    next.levels[id] += queued(accepted, id);
    return { id, from: state.levels[id], level: next.levels[id] };
  });
  for (let i = state.levels.featSite; i < next.levels.featSite; i++) next.featDays.push(state.day);
  next.resources = paid;
  next.soldiers += accepted.train;
  const departed = [];
  for (const { to, soldiers, intent } of orders.march || []) {
    const n = Math.min(soldiers, freeToSend(state, accepted, to));
    if (n <= 0 || to === state.site || accepted.march.some(m => m.to === to)) continue;
    accepted.march.push({ to, soldiers: n });
    const { arrive, home } = trip(state, to);
    const army = { to, soldiers: n, intent: intent === "conquer" ? "conquer" : "loot", sent: state.day, arrive, home, loot: null };
    next.armies.push(army);
    next.soldiers -= n;
    departed.push({ ...army });
  }
  // What fighting does to this town is noted here for the report.
  const day = { from: state, next, accepted, finished, departed, taken: { wood: 0, stone: 0, grain: 0 }, fell: 0, fellAway: 0 };
  return day;
}

// Second half: armies get home, then production, the storage limit and upkeep.
export function endDay(day) {
  const { from: state, next, accepted, finished, departed, taken } = day;
  const back = next.armies.filter(a => a.loot && a.home <= state.day + 1);
  next.armies = next.armies.filter(a => !back.includes(a));
  back.forEach(a => next.soldiers += a.soldiers);
  const cap = storageCap(next.levels.storage);
  const resources = Object.keys(next.resources).map(res => {
    const sources = TILES.filter(t => t.makes === res).map(t => produced(next.levels[t.id]));
    const made = sources.reduce((a, b) => a + b, 0);
    const brought = back.reduce((sum, a) => sum + a.loot[res], 0);
    const before = state.resources[res];
    const total = next.resources[res] + brought + made;
    const after = Math.min(cap, total);
    next.resources[res] = after;
    return { res, before, after, sources, made, brought, taken: taken[res],
      spent: before - (total - brought - made) - taken[res], lost: total - after };
  });
  // Upkeep: the population eats first, then soldiers, wherever they are.
  // Soldiers who can't be fed leave, those at home first.
  const { upkeep } = CONFIG.soldier;
  const grain = resources.find(r => r.res === "grain");
  grain.popAte = Math.min(grain.after, population(next.levels) * CONFIG.populationUpkeep);
  grain.after -= grain.popAte;
  const deserted = Math.max(0, armySize(next) - Math.floor(grain.after / upkeep));
  let leaving = deserted;
  for (const group of [next, ...next.armies]) {
    const n = Math.min(group.soldiers, leaving);
    group.soldiers -= n;
    leaving -= n;
  }
  next.armies = next.armies.filter(a => a.soldiers);
  grain.eaten = armySize(next) * upkeep;
  grain.after -= grain.eaten;
  next.resources.grain = grain.after;
  const army = { before: state.soldiers, awayBefore: away(state), trained: accepted.train,
    cost: times(soldierCost(state.levels.barracks), accepted.train),
    sent: departed.reduce((sum, a) => sum + a.soldiers, 0), back: back.reduce((sum, a) => sum + a.soldiers, 0),
    fell: day.fell, fellAway: day.fellAway, deserted, eaten: grain.eaten, after: next.soldiers, away: away(next) };
  if (state.day >= CONFIG.days) next.over = true;
  else next.day += 1;
  const returned = back.map(a => ({ from: a.to, soldiers: a.soldiers, loot: a.loot }));
  return { state: next, report: { day: state.day, cap, finished, departed, returned, resources, army, over: next.over } };
}

// A whole day with no fighting. It powers the next-day preview, which uses my town alone.
export function resolveTown(state, orders) {
  return state.over ? { state, report: null } : endDay(startDay(state, orders));
}
