// A match: every town resolved together, and the final standings. No screen code.
import { CONFIG } from "./config.js";
import { newState, resolveTown, population } from "./rules.js";
import { botTraits, botOrders } from "./bots.js";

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
    state: newState()
  }));
  return { seed, day: CONFIG.start.day, over: false, towns };
}

// All players' orders, one per seat, resolve at once. The old match is left unchanged.
// Nothing here is random yet: the seed is for the draws that later phases need.
export function resolveDay(match, orders, seed = match.seed) {
  if (match.over) return { match, reports: null, standings: null };
  const results = match.towns.map((town, seat) => resolveTown(town.state, orders[seat] || { upgrades: [], train: 0 }));
  const over = match.day >= CONFIG.days;
  const next = {
    ...match, seed,
    day: over ? match.day : match.day + 1,
    over,
    towns: match.towns.map((town, seat) => ({ ...town, state: results[seat].state }))
  };
  return { match: next, reports: results.map(r => r.report), standings: over ? standings(next) : null };
}

// One day with the bots filling in their own orders. Each bot is given only its own town.
export function playDay(match, myOrders) {
  const orders = match.towns.map(town => town.strategy ? botOrders(town.strategy, town.state, town.traits) : myOrders);
  return { ...resolveDay(match, orders), orders };
}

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
    army: state.soldiers,
    population: population(state.levels),
    resources: Object.values(state.resources).reduce((a, b) => a + b, 0)
  })).sort(compare);
  rows.forEach((row, i) => row.place = i && !compare(row, rows[i - 1]) ? rows[i - 1].place : i + 1);
  return rows;
}
