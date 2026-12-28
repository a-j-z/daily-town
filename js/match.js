// A match: every town resolved together, and the final standings. No screen code.
import { CONFIG } from "./config.js";
import { newState, startDay, endDay, population, armySize, protectedAmount } from "./rules.js";
import { botTraits, botOrders } from "./bots.js";
import { SITES, townSites, townSize } from "./map.js";
import { fight, plunder } from "./combat.js";

// A repeatable random number generator, so a seed always gives the same match.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// `strategies` has one entry per seat. null is a person, anything else is a kind of bot.
export function newMatch(seed, strategies = [null, ...CONFIG.bots]) {
  const random = seededRandom(seed);
  const names = [...CONFIG.aliases];
  const towns = strategies.map(strategy => ({
    alias: names.splice(Math.floor(random() * names.length), 1)[0],
    strategy,
    traits: strategy ? botTraits(strategy, random) : null,
    state: newState(),
    seen: {}   // by site: what this town's armies found there last
  }));
  townSites(random, towns.length).forEach((site, seat) => towns[seat].state.site = site);
  // What lies at each site. Null where there is a town.
  const stock = () => Math.floor(random() * (CONFIG.siteResources.startMax + 1));
  const sites = SITES.map((_, site) => towns.some(t => t.state.site === site) ? null
    : { wood: stock(), stone: stock(), grain: stock() });
  return { seed, day: CONFIG.start.day, over: false, towns, sites };
}

// The armies due today meet at their targets. Changes `days` and `sites`, and returns the battles.
function battle(match, days, sites) {
  const targets = new Map();
  days.forEach(({ next }, seat) => next.armies.forEach(army => {
    if (army.loot || army.arrive > match.day + 1) return;
    if (!targets.has(army.to)) targets.set(army.to, []);
    targets.get(army.to).push({ seat, army });
  }));
  return [...targets].map(([site, parties]) => {
    const holder = match.towns.findIndex(t => t.state.site === site);
    const home = days[holder];
    const sides = parties.map(({ seat, army }) => ({ seat, army, role: army.intent, soldiers: army.soldiers }));
    if (home) sides.unshift({ seat: holder, role: "defend", soldiers: home.next.soldiers });
    const fought = fight(sides);

    // Survivors carry off what they can. A town keeps its protected amount of each resource.
    const store = home ? home.next.resources : sites[site];
    const safe = home ? protectedAmount(home.next.levels.storage) : 0;
    const raiders = fought.filter(s => s.role !== "defend");
    const loads = plunder(Object.fromEntries(Object.entries(store).map(([r, n]) => [r, n - safe])),
      raiders.map(s => s.left * CONFIG.soldier.carry));
    raiders.forEach((side, i) => {
      side.took = loads[i];
      Object.entries(loads[i]).forEach(([r, n]) => {
        store[r] -= n;
        if (home) home.taken[r] += n;
      });
      days[side.seat].fellAway += side.soldiers - side.left;
      Object.assign(side.army, { soldiers: side.left, loot: loads[i] });
    });
    if (home) {
      home.next.soldiers = fought[0].left;
      home.fell = fought[0].soldiers - fought[0].left;
    }
    days.forEach(d => d.next.armies = d.next.armies.filter(a => a.soldiers));
    return {
      site, town: home ? holder : null, safe,
      sides: fought.map(({ seat, army, role, soldiers, left, strength, took }) =>
        ({ seat, role, soldiers, lost: soldiers - left, strength, took: took || null, home: army ? army.home : null }))
    };
  });
}

// Armies on their way to a town. A town can't see how big they are or what they mean to do.
// One-day attacks are fought the day they are sent, so they never show up here.
export const incoming = (match, seat) => match.towns.flatMap((town, from) => town.state.armies
  .filter(a => !a.loot && from !== seat && a.to === match.towns[seat].state.site)
  .map(a => ({ seat: from, arrive: a.arrive })))
  .sort((a, b) => a.arrive - b.arrive);

// The Feat stages that some town has reached today for the first time in the match, and who did.
function featNews(before, after) {
  const best = towns => Math.max(...towns.map(t => t.state.levels.featSite));
  const news = [];
  for (let stage = best(before) + 1; stage <= best(after); stage++)
    news.push({ stage, seats: after.flatMap((t, seat) => t.state.levels.featSite >= stage ? [seat] : []) });
  return news;
}

// All players' orders, one per seat, resolve at once. The old match is left unchanged.
// Nothing here is random yet: the seed is for the draws that later phases need.
export function resolveDay(match, orders, seed = match.seed) {
  if (match.over) return { match, reports: null, standings: null };
  const days = match.towns.map((town, seat) => startDay(town.state, orders[seat] || { upgrades: [], train: 0 }));
  const sites = match.sites.map(s => s && { ...s });
  const battles = battle(match, days, sites);
  const results = days.map(endDay);
  const { perDay, max } = CONFIG.siteResources;
  sites.forEach(s => s && Object.keys(s).forEach(r => s[r] = Math.min(max, s[r] + perDay)));

  const over = match.day >= CONFIG.days;
  const next = {
    ...match, seed, sites,
    day: over ? match.day : match.day + 1,
    over,
    towns: match.towns.map((town, seat) => {
      const seen = { ...town.seen };
      battles.forEach(b => {
        const mine = b.sides.find(s => s.seat === seat && s.role !== "defend");
        if (!mine) return;
        const defender = b.sides.find(s => s.role === "defend");
        seen[b.site] = { day: match.day + 1, soldiers: defender ? defender.soldiers - defender.lost : null,
          took: Object.values(mine.took).reduce((a, c) => a + c, 0), survived: mine.soldiers - mine.lost };
      });
      return { ...town, seen, state: results[seat].state };
    })
  };
  const news = featNews(match.towns, next.towns);
  const reports = results.map(({ report }, seat) => ({
    ...report,
    news,
    battles: battles.filter(b => b.sides.some(s => s.seat === seat)),
    incoming: over ? [] : incoming(next, seat)
  }));
  return { match: next, reports, standings: over ? standings(next) : null };
}

// Everything a bot is allowed to know: its own town, the map, what is coming and what it has seen.
export const botView = (match, seat) => ({
  seat,
  town: match.towns[seat].state,
  towns: mapView(match),
  incoming: incoming(match, seat),
  seen: match.towns[seat].seen
});

// One day with the bots filling in their own orders.
export function playDay(match, myOrders) {
  const orders = match.towns.map((town, seat) => town.strategy
    ? botOrders(town.strategy, botView(match, seat), town.traits) : myOrders);
  return { ...resolveDay(match, orders), orders };
}

// All that anyone can see of the towns on the map.
export const mapView = match => match.towns.map(({ alias, state }, seat) => ({
  seat, alias, site: state.site,
  feat: state.levels.featSite,
  size: townSize(population(state.levels))
}));

// Best first. Towns equal on every count share a place.
const TIE_BREAKS = ["feat", "army", "population", "resources"];
const compare = (a, b) => {
  const key = TIE_BREAKS.find(k => a[k] !== b[k]);
  return key ? b[key] - a[key] : 0;
};

export function standings(match) {
  const rows = match.towns.map(({ alias, strategy, state }, seat) => ({
    seat, alias, strategy,
    feat: state.levels.featSite,
    army: armySize(state),
    population: population(state.levels),
    resources: Object.values(state.resources).reduce((a, b) => a + b, 0)
  })).sort(compare);
  rows.forEach((row, i) => row.place = i && !compare(row, rows[i - 1]) ? rows[i - 1].place : i + 1);
  return rows;
}
