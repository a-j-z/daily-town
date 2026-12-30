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

// ---------- Units ----------
export const UNITS = Object.keys(CONFIG.units);   // "soldiers", "scouts"
export const TRAINING = { soldiers: "train", scouts: "trainScouts" };   // where orders hold each
const zero = () => Object.fromEntries(UNITS.map(k => [k, 0]));
export const headcount = group => UNITS.reduce((sum, k) => sum + group[k], 0);
// Grain all of a town's units eat in a day, wherever they are.
export const upkeepOf = state => [state, ...state.armies].reduce((sum, group) =>
  sum + UNITS.reduce((n, k) => n + group[k] * CONFIG.units[k].upkeep, 0), 0);

// ---------- Game rules (no screen code) ----------
export function newState() {
  const s = CONFIG.start;
  return {
    day: s.day,
    resources: { wood: s.resource, stone: s.resource, grain: s.resource },
    levels: Object.fromEntries(TILES.map(t => [t.id, isFeat(t) ? s.featLevel : s.buildingLevel])),
    featDays: [],
    soldiers: s.soldiers,   // the ones at home
    scouts: s.scouts,
    artifacts: s.artifacts, // the ones at home
    battle: 0,              // battle points earned by killing
    armies: [],             // the ones marching: {to, soldiers, scouts, intent, sent, arrive, home, loot, artifacts}
    shipments: [],          // trade goods on their way here: {res, amount, sent, arrive}
    holds: [],              // goods set aside for my open offers, still in storage: {res, amount, until}
    over: false
  };
}

const grown = ({ base, growth }, level) => Math.round(base * growth ** (level - 1) / 5) * 5;
export const produced = level => level ? grown(CONFIG.production, level) : 0;
export const storageCap = level => grown(CONFIG.storage, level);
export const times = (cost, n) => Object.fromEntries(Object.entries(cost).map(([r, c]) => [r, c * n]));
export const population = levels => Object.values(levels).reduce((sum, level) => sum + level, 0);
export const away = (state, kind = "soldiers") => state.armies.reduce((sum, a) => sum + a[kind], 0);
export const armySize = state => state.soldiers + away(state);   // scouts don't count as army
// At home and on the way back.
export const artifactsOwned = state => state.artifacts + state.armies.reduce((sum, a) => sum + a.artifacts, 0);

export const typeOf = id => TILES.find(t => t.id === id);
export const isFeat = t => t.type === "featSite";
export const unit = t => isFeat(t) ? "stage" : "level";
// What a Feat stage costs, counting from 1.
export const featCost = stage => times(CONFIG.feat.cost, CONFIG.feat.growth ** (stage - 1));
// Battle points needed for `n` game points in all, and the game points some battle points are worth.
export const battleCost = n => n * CONFIG.battle.first + CONFIG.battle.step * n * (n - 1) / 2;
export const battlePoints = battle => {
  let n = 0;
  while (battle >= battleCost(n + 1)) n++;
  return n;
};
// Game points: one for each Feat stage and each artifact held, and those from battle.
export const score = state => state.levels.featSite + artifactsOwned(state) + battlePoints(state.battle);
// How strong all of a town's units would be defending, wherever they are.
export const defense = state => UNITS.reduce((sum, k) =>
  sum + (state[k] + away(state, k)) * CONFIG.units[k].defense, 0);
export const unitCost = (kind, level) => Object.fromEntries(Object.entries(CONFIG.units[kind].cost)
  .map(([r, n]) => [r, Math.max(1, Math.round(n * (1 - CONFIG.barracksDiscount) ** (level - 1)))]));
// Level 0 is only the tutorial's practice town, where putting a thing up costs the base price.
export const upgradeCost = (t, level) => isFeat(t) ? featCost(level + 1) : Object.fromEntries(Object.entries(
  CONFIG.upgradeCost[t.type === "townCenter" ? "townCenter" : "standard"]).map(([r, n]) =>
    [r, level ? grown({ base: n * (1 + CONFIG.costWeight), growth: CONFIG.costGrowth }, level) : n]));

// Each entry in orders.upgrades is one level, so a building can appear more than once.
export const queued = (orders, id) => orders.upgrades.filter(x => x === id).length;
export const staged = orders => [...new Set(orders.upgrades)];
export function totalCost(t, from, to) {
  const sum = {};
  for (let level = from; level < to; level++)
    Object.entries(upgradeCost(t, level)).forEach(([r, n]) => sum[r] = (sum[r] || 0) + n);
  return sum;
}

// What is still in storage once today's upgrades and units are paid for. Raiders can take any of it,
// goods on offer included.
export function stored(state, orders) {
  const left = { ...state.resources };
  staged(orders).forEach(id => {
    const from = state.levels[id];
    Object.entries(totalCost(typeOf(id), from, from + queued(orders, id))).forEach(([r, n]) => left[r] -= n);
  });
  UNITS.forEach(k => Object.entries(unitCost(k, state.levels.barracks))
    .forEach(([r, n]) => left[r] -= n * (orders[TRAINING[k]] || 0)));
  return left;
}

// Goods on offer can't be spent on anything else.
export const onOffer = state => {
  const sum = {};
  (state.holds || []).forEach(({ res, amount }) => sum[res] = (sum[res] || 0) + amount);
  return sum;
};

// What is left to spend after today's orders.
export function available(state, orders) {
  const left = stored(state, orders), aside = onOffer(state), trade = traded(orders);
  // Raiders may have left less than what was set aside.
  Object.keys(left).forEach(r => left[r] -= Math.min(aside[r] || 0, state.resources[r]) + (trade[r] || 0));
  return left;
}

// ---------- Trade ----------
// What today's trade orders commit: the goods offered, and the price of each offer taken.
export function traded(orders) {
  const sum = {};
  const add = (r, n) => sum[r] = (sum[r] || 0) + n;
  if (orders.offer) add(orders.offer.give, orders.offer.amount);
  (orders.accept || []).forEach(o => add(o.want, o.ask));
  return sum;
}

// The least and most that can be asked for this many goods.
export const askRange = amount => [Math.ceil(amount * CONFIG.trade.ratio[0]), Math.floor(amount * CONFIG.trade.ratio[1])];

// Why an offer of {give, amount, want, ask} can't be posted (null if it can). It takes the place of
// any offer already among today's orders.
export function checkOffer(state, orders, { give, amount, want, ask }) {
  if (state.over) return "The game is over.";
  if (state.day >= CONFIG.days) return "It is the last day, so nobody could take it.";
  if (!(give in state.resources) || !(want in state.resources) || give === want) return "Trade one resource for a different one.";
  if (!Number.isInteger(amount) || amount < 1 || amount > CONFIG.trade.max) return `An offer gives 1 to ${CONFIG.trade.max}.`;
  const [low, high] = askRange(amount);
  if (!Number.isInteger(ask) || ask < low || ask > high) return `For ${amount}, ask ${low} to ${high}.`;
  const short = amount - available(state, { ...orders, offer: null })[give];
  return short > 0 ? `You need ${short} more ${give}.` : null;
}

// Why an offer on the market, {id, give, amount, want, ask, days}, can't be taken (null if it can).
export function checkAccept(state, orders, offer) {
  if (state.over) return "The game is over.";
  if ((orders.accept || []).some(o => o.id === offer.id)) return "Already taken.";
  if (state.day + offer.days > CONFIG.days + 1) return "It would arrive after the game ends.";
  const short = offer.ask - available(state, orders)[offer.want];
  return short > 0 ? `You need ${short} more ${offer.want}.` : null;
}

// Cost of the next level, and why it can't be ordered (null if it can).
export function checkUpgrade(state, orders, id) {
  const t = typeOf(id), level = state.levels[id] + queued(orders, id);
  const cost = upgradeCost(t, level), left = available(state, orders);
  const limit = state.levels.townCenter + CONFIG.levelsAboveTownCenter;
  const cap = storageCap(state.levels.storage);
  const short = Object.entries(cost).filter(([r, n]) => n > left[r]).map(([r, n]) => `${n - left[r]} more ${r}`);
  let reason = null;
  if (state.over) reason = "The game is over.";
  else if (t.type !== "townCenter" && level >= limit) reason = queued(orders, "townCenter")
    ? `Level ${limit} is the limit until your town center upgrade finishes.`
    : `Upgrade the town center first. It limits this to level ${limit}.`;
  else if (Object.values(cost).some(n => n > cap)) reason = `This costs more than storage can hold (${cap}). Upgrade storage first.`;
  else if (short.length) reason = `You need ${short.join(" and ")}.`;
  return { cost, reason };
}

// Cost of one unit, and why `count` of them can't be ordered (null if they can).
export function checkTrain(state, orders, count = 1, kind = "soldiers") {
  const cost = unitCost(kind, state.levels.barracks), left = available(state, orders);
  const short = Object.entries(cost).filter(([r, n]) => n * count > left[r]).map(([r, n]) => `${n * count - left[r]} more ${r}`);
  const reason = state.over ? "The game is over." : short.length ? `You need ${short.join(" and ")}.` : null;
  return { cost, reason };
}

// Takes trade goods out of storage and sends the other side's on their way here.
export function swapGoods(day, give, get) {
  day.next.resources[give.res] -= give.amount;
  day.sent[give.res] += give.amount;
  day.next.shipments.push({ ...get, sent: day.from.day });
}

// What the preview takes for granted: nobody closer wants an offer I take, and its owner still has the goods.
function assumeDeals(day) {
  day.accepted.accept.forEach(o => {
    const pay = Math.min(o.ask, Math.max(0, day.next.resources[o.want]));
    if (pay) swapGoods(day, { res: o.want, amount: pay },
      { res: o.give, amount: Math.round(o.amount * pay / o.ask), arrive: day.from.day + o.days });
  });
  return day;
}

// How many units at home aren't already ordered to march somewhere else.
// Units trained today can't march until tomorrow.
export const freeToSend = (state, orders, to, kind = "soldiers") => state[kind]
  - (orders.march || []).filter(m => m.to !== to).reduce((sum, m) => sum + (m[kind] || 0), 0);

// The latest count of a site's guards among what a town has seen there, as {day, count}, or null.
export const guardsSeen = ({ scout, visit, relics } = {}) =>
  [[scout, scout?.guards], [relics, relics?.guards], [visit, visit?.soldiers]]
    .filter(([, count]) => count != null)
    .map(([{ day }, count]) => ({ day, count }))
    .sort((a, b) => b.day - a.day)[0] || null;

// How many that could be by a later day, when they have grown back some. `seen` is from guardsSeen.
export const guardsBy = (seen, day) =>
  Math.min(CONFIG.guards.range[1], seen.count + (day - seen.day) * CONFIG.guards.regrow);

// The days an army sent today would reach a site and get home again.
export function trip(state, to) {
  const days = travelDays(state.site, to);
  return { days, arrive: state.day + days, home: state.day + 2 * days };
}

// One town's day, in two halves so that armies can fight in between.
// First half: pay for orders, upgrades and training finish, armies leave. The old state is left unchanged.
export function startDay(state, orders) {
  const next = JSON.parse(JSON.stringify(state));
  const accepted = { upgrades: [], train: 0, trainScouts: 0, march: [], offer: null, accept: [] };
  orders.upgrades.forEach(id => {
    if (!checkUpgrade(state, accepted, id).reason) accepted.upgrades.push(id);
  });
  UNITS.forEach(k => {
    for (let i = 0; i < (orders[TRAINING[k]] || 0); i++)
      if (!checkTrain(state, accepted, 1, k).reason) accepted[TRAINING[k]]++;
  });
  for (const offer of orders.accept || [])
    if (!checkAccept(state, accepted, offer)) accepted.accept.push(offer);
  if (orders.offer && !checkOffer(state, accepted, orders.offer)) accepted.offer = orders.offer;
  const paid = stored(state, accepted);
  const finished = staged(accepted).map(id => {
    next.levels[id] += queued(accepted, id);
    return { id, from: state.levels[id], level: next.levels[id] };
  });
  for (let i = state.levels.featSite; i < next.levels.featSite; i++) next.featDays.push(state.day);
  next.resources = paid;
  UNITS.forEach(k => next[k] += accepted[TRAINING[k]]);
  const departed = [];
  for (const order of orders.march || []) {
    const { to, intent } = order;
    const group = Object.fromEntries(UNITS.map(k =>
      [k, Math.max(0, Math.min(order[k] || 0, freeToSend(state, accepted, to, k)))]));
    if (!headcount(group) || to === state.site || accepted.march.some(m => m.to === to)) continue;
    accepted.march.push({ to, ...group });
    const { arrive, home } = trip(state, to);
    const army = { to, ...group, intent: intent === "conquer" ? "conquer" : "loot", sent: state.day, arrive, home, loot: null, artifacts: 0 };
    next.armies.push(army);
    UNITS.forEach(k => next[k] -= group[k]);
    departed.push({ ...army });
  }
  // What fighting does to this town is noted here for the report, and what the market does in `trade`.
  // Trade goods only leave after the fighting: `sent` is what did, `trade` what the report says of it.
  const day = { from: state, next, accepted, finished, departed, taken: { wood: 0, stone: 0, grain: 0 }, fell: zero(), fellAway: zero(),
    sent: { wood: 0, stone: 0, grain: 0 }, trade: [] };
  return day;
}

// Second half: armies and trade goods arrive, then production, upkeep and last the storage limit.
export function endDay(day) {
  const { from: state, next, accepted, finished, departed, taken } = day;
  const back = next.armies.filter(a => a.loot && a.home <= state.day + 1);
  next.armies = next.armies.filter(a => !back.includes(a));
  back.forEach(a => {
    UNITS.forEach(k => next[k] += a[k]);
    next.artifacts += a.artifacts;
  });
  const arrived = next.shipments.filter(s => s.arrive <= state.day + 1);
  next.shipments = next.shipments.filter(s => !arrived.includes(s));
  // Offers past their last day let go of their goods, and today's offer takes hold of its own.
  next.holds = (state.holds || []).filter(h => h.until > state.day);
  if (accepted.offer) next.holds.push({ res: accepted.offer.give, amount: accepted.offer.amount, until: state.day + CONFIG.trade.days });
  const cap = storageCap(next.levels.storage);
  const resources = Object.keys(next.resources).map(res => {
    const sources = TILES.filter(t => t.makes === res).map(t => produced(next.levels[t.id]));
    const made = sources.reduce((a, b) => a + b, 0);
    const brought = back.reduce((sum, a) => sum + a.loot[res], 0);
    const goods = arrived.reduce((sum, s) => sum + (s.res === res ? s.amount : 0), 0);
    const before = state.resources[res];
    const sent = day.sent[res];
    const spent = before - next.resources[res] - taken[res] - sent;
    return { res, before, sources, made, brought, goods, taken: taken[res], spent, sent, held: onOffer(next)[res] || 0,
      total: next.resources[res] + brought + goods + made };
  });
  // Upkeep: the population eats first, then units, wherever they are.
  // Those who can't be fed leave: at home first, and soldiers before scouts.
  const grain = resources.find(r => r.res === "grain");
  grain.popAte = Math.min(grain.total, population(next.levels) * CONFIG.populationUpkeep);
  const deserted = zero();
  let short = upkeepOf(next) - (grain.total - grain.popAte);
  for (const group of [next, ...next.armies]) for (const k of UNITS) {
    const n = Math.min(group[k], Math.ceil(Math.max(0, short) / CONFIG.units[k].upkeep));
    group[k] -= n;
    deserted[k] += n;
    short -= n * CONFIG.units[k].upkeep;
  }
  // Artifacts are never lost: if a whole army starves, what it carried still gets home.
  next.armies = next.armies.filter(a => {
    if (!headcount(a)) next.artifacts += a.artifacts;
    return headcount(a);
  });
  grain.eaten = upkeepOf(next);
  // Only what is left after eating has to fit in storage.
  resources.forEach(r => {
    const left = r.total - (r.popAte || 0) - (r.eaten || 0);
    r.after = next.resources[r.res] = Math.min(cap, left);
    r.lost = left - r.after;
    delete r.total;
  });
  // The report on units: totals paid and eaten, and what happened to each kind.
  const army = { cost: {}, eaten: grain.eaten, deserted: headcount(deserted) };
  UNITS.forEach(k => {
    const trained = accepted[TRAINING[k]], cost = times(unitCost(k, state.levels.barracks), trained);
    Object.entries(cost).forEach(([r, n]) => army.cost[r] = (army.cost[r] || 0) + n);
    army[k] = { before: state[k], awayBefore: away(state, k), trained, cost,
      sent: departed.reduce((sum, a) => sum + a[k], 0), back: back.reduce((sum, a) => sum + a[k], 0),
      fell: day.fell[k], fellAway: day.fellAway[k], deserted: deserted[k], after: next[k], away: away(next, k) };
  });
  if (state.day >= CONFIG.days) next.over = true;
  else next.day += 1;
  const returned = back.map(a => ({ from: a.to, soldiers: a.soldiers, scouts: a.scouts, loot: a.loot, artifacts: a.artifacts }));
  const trade = { offer: accepted.offer, accept: accepted.accept, events: day.trade, arrived };
  return { state: next, report: { day: state.day, cap, finished, departed, returned, resources, army, trade, over: next.over } };
}

// A whole day with no fighting. It powers the next-day preview, which uses my town alone.
export function resolveTown(state, orders) {
  return state.over ? { state, report: null } : endDay(assumeDeals(startDay(state, orders)));
}
