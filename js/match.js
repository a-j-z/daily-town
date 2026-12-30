// A match: every town resolved together, and the final standings. No screen code.
import { CONFIG } from "./config.js";
import { newState, startDay, endDay, swapGoods, population, armySize, artifactsOwned, score, battlePoints, defense, headcount, UNITS } from "./rules.js";
import { botTraits, botOrders } from "./bots.js";
import { SITES, townSites, townSize, travelDays } from "./map.js";
import { fight, credit, plunder } from "./combat.js";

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
    seen: {}   // by site: {visit, scout, relics}, what this town's armies and scouts last found there
  }));
  townSites(random, towns.length).forEach((site, seat) => towns[seat].state.site = site);
  // What lies at each site. Null where there is a town.
  const stock = () => Math.floor(random() * (CONFIG.siteResources.startMax + 1));
  const sites = SITES.map((_, site) => towns.some(t => t.state.site === site) ? null
    : { wood: stock(), stone: stock(), grain: stock() });
  // The guards of each: {artifacts, guards, full}. `full` is what they grow back to.
  const [few, many] = CONFIG.guards.range;
  const guards = sites.map(site => {
    if (!site) return null;
    const full = few + Math.floor(random() * (many - few + 1));
    return { artifacts: 0, guards: full, full };
  });
  // The artifacts, each dropped on any empty site: a site can get more than one.
  const empty = SITES.map((_, site) => site).filter(site => sites[site]);
  for (let i = 0; i < CONFIG.artifacts.count; i++) guards[empty[Math.floor(random() * empty.length)]].artifacts++;
  // best: the most points yet. offers: those still open, {id, seat, day, give, amount, want, ask}.
  return { seed, day: CONFIG.start.day, over: false, best: 0, offers: [], lastOffer: 0, towns, sites, guards };
}

// ---------- Trade ----------
const between = (match, a, b) => travelDays(match.towns[a].state.site, match.towns[b].state.site);

// The offers a town can take, nearest first. It sees what each gives, asks and how far it is, never
// whose it is.
export const market = (match, seat) => match.offers.filter(o => o.seat !== seat)
  .map(({ id, give, amount, want, ask, seat: from }) => ({ id, give, amount, want, ask, days: between(match, from, seat) }))
  .sort((a, b) => a.days - b.days || a.id - b.id);

// A town's own open offers, and how many days each can still be taken, counting today.
export const myOffers = (match, seat) => match.offers.filter(o => o.seat === seat)
  .map(({ id, give, amount, want, ask, day }) => ({ id, give, amount, want, ask, left: day + CONFIG.trade.days + 1 - match.day }));

// Settles the offers once the fighting is over, when both sides have what raiders left them. A deal
// goes through as far as it can: both sides shrink together. Changes `days`; returns what is open.
function deal(match, days, seed) {
  const over = match.day >= CONFIG.days;
  const open = [];
  let lastOffer = match.lastOffer;
  for (const offer of match.offers) {
    const { id, give, amount, want, ask } = offer;
    const seller = days[offer.seat];
    const terms = { id, give, amount, want, ask };
    const has = (day, res) => Math.max(0, day.next.resources[res]);
    const last = over || match.day - offer.day >= CONFIG.trade.days;
    // The closer town goes first, then a seeded draw.
    const random = seededRandom(seed ^ Math.imul(id, 2654435761));
    const takers = days.flatMap(day => day.accepted.accept.filter(o => o.id === id).map(o => ({ day, far: o.days, draw: random() })))
      .sort((a, b) => a.far - b.far || a.draw - b.draw);
    let done = false;
    for (const { day: buyer, far } of takers) {
      if (done) { buyer.trade.push({ kind: "missed", ...terms }); continue; }
      const supply = Math.min(amount, has(seller, give));
      const goods = Math.min(supply, Math.floor(has(buyer, want) * amount / ask));
      const price = Math.min(has(buyer, want), Math.round(goods * ask / amount));
      if (!supply) {   // nothing left to sell, so the offer is off
        buyer.trade.push({ kind: "off", ...terms, mine: false });
        seller.trade.push({ kind: "off", ...terms, mine: true });
        done = true;
      } else if (!goods || !price) {   // nothing left to pay with, so the next in line gets a turn
        buyer.trade.push({ kind: "unpaid", ...terms, mine: true });
        seller.trade.push({ kind: "unpaid", ...terms, mine: false, open: !last });
      } else {
        const arrive = match.day + far;
        swapGoods(seller, { res: give, amount: goods }, { res: want, amount: price, arrive });
        swapGoods(buyer, { res: want, amount: price }, { res: give, amount: goods, arrive });
        // `short` is whose goods ran low, if the deal is smaller than the offer.
        const cut = goods < amount ? (goods < supply ? "buyer" : "seller") : null;
        const deal = { ...terms, goods, price, arrive };
        seller.trade.push({ kind: "sold", ...deal, short: cut && (cut === "seller" ? "me" : "them") });
        buyer.trade.push({ kind: "bought", ...deal, short: cut && (cut === "buyer" ? "me" : "them") });
        done = true;
      }
    }
    if (done) continue;
    if (!last) open.push(offer);
    else if (!takers.length) seller.trade.push({ kind: "expired", ...terms });
  }
  days.forEach((day, seat) => day.accepted.offer && !over && open.push({ id: ++lastOffer, seat, day: match.day, ...day.accepted.offer }));
  return { offers: open, lastOffer };
}

// The armies due today meet at their targets. Changes `days`, `sites` and `guards`, and returns
// the battles and what the surviving scouts saw.
function arrivals(match, days, sites, guards) {
  const targets = new Map();
  days.forEach(({ next }, seat) => next.armies.forEach(army => {
    if (army.loot || army.arrive > match.day + 1) return;
    if (!targets.has(army.to)) targets.set(army.to, []);
    targets.get(army.to).push({ seat, army });
  }));
  const battles = [], scouting = [];
  for (const [site, parties] of targets) {
    const holder = match.towns.findIndex(t => t.state.site === site);
    const home = days[holder];
    // Scouts sent alone go unnoticed unless a town has at least as many. They always slip past guards.
    const watch = home ? home.next.scouts : 0;
    parties.forEach(p => {
      p.spotted = p.army.scouts > 0 && watch >= p.army.scouts;
      p.army.loot = { wood: 0, stone: 0, grain: 0 };   // set on arrival, so they now head home
    });
    const fighting = parties.filter(p => p.army.soldiers || p.spotted);
    if (fighting.length) battles.push(battle(site, home ? holder : null, fighting, days, sites, guards));

    // Scouts report what is there once the fighting is over.
    parties.forEach(({ seat, army }) => {
      if (!army.scouts) return;
      const detail = army.scouts >= CONFIG.scouting.detail;
      const all = army.scouts >= CONFIG.scouting.artifacts;
      scouting.push({
        seat, site, town: home ? holder : null, count: army.scouts,
        ...(!home ? {
          guards: guards[site].guards,
          ...(detail ? { resources: { ...sites[site] } } : {}),
          ...(all ? { artifacts: guards[site].artifacts } : {})
        } : {
          soldiers: home.next.soldiers, scouts: home.next.scouts,
          // Its Feat stages are kept back like its artifacts: with the points, either would give away the other.
          ...(detail ? { resources: { ...home.next.resources }, levels: { ...home.next.levels, ...(all ? {} : { featSite: undefined }) } } : {}),
          ...(all ? { artifacts: home.next.artifacts } : {})
        }),
        others: parties.filter(o => o.army !== army && (o.army.soldiers || o.spotted) && headcount(o.army))
          .map(o => ({ seat: o.seat, soldiers: o.army.soldiers, scouts: o.army.scouts }))
      });
    });
  }
  days.forEach(d => d.next.armies = d.next.armies.filter(headcount));
  return { battles, scouting };
}

// One fight, then artifacts and loot for those left standing.
function battle(site, holder, fighting, days, sites, guards) {
  const home = days[holder ?? -1];
  const post = guards[site];   // null at a town
  const sides = fighting.map(({ seat, army, spotted }) =>
    ({ seat, army, spotted, role: army.intent, soldiers: army.soldiers, scouts: army.scouts }));
  if (home) sides.unshift({ seat: holder, role: "defend", soldiers: home.next.soldiers, scouts: home.next.scouts });
  if (post?.guards) sides.unshift({ seat: null, role: "defend", soldiers: post.guards, scouts: 0, overrun: CONFIG.guards.overrun });
  const fought = fight(sides);
  const won = credit(fought, s => s.seat !== null || CONFIG.battle.guards);
  fought.forEach((s, i) => { if (s.seat !== null) days[s.seat].next.battle += won[i]; });
  const defender = fought[0].role === "defend" ? fought[0] : null;
  const carry = side => UNITS.reduce((sum, k) => sum + side.left[k] * CONFIG.units[k].carry, 0);

  // Artifacts can only be taken once no defender is left standing. A conqueror still there takes them
  // (there is at most one), and failing that the strongest looter, unless two are equally strong.
  const held = home ? home.next.artifacts : post.artifacts;
  const alive = fought.filter(s => s.role !== "defend" && s.left.soldiers);
  const [first, second] = alive.filter(s => s.role === "loot").sort((a, b) => b.strength - a.strength);
  const winner = (!defender || !headcount(defender.left))
    && (alive.find(s => s.role === "conquer") || (first?.strength > (second?.strength ?? 0) ? first : null));
  const taken = winner ? Math.min(held, Math.floor(carry(winner) / CONFIG.artifacts.carry)) : 0;
  if (taken) {
    winner.army.artifacts += taken;
    if (home) home.next.artifacts -= taken;
    else post.artifacts -= taken;
  }
  if (post && defender) post.guards = defender.left.soldiers;

  // Survivors carry off what they can.
  const store = home ? home.next.resources : sites[site];
  const raiders = fought.filter(s => s.role !== "defend");
  const loads = plunder(store, raiders.map(s => carry(s) - (s === winner ? taken * CONFIG.artifacts.carry : 0)));
  raiders.forEach((side, i) => {
    side.took = loads[i];
    Object.entries(loads[i]).forEach(([r, n]) => {
      store[r] -= n;
      if (home) home.taken[r] += n;
    });
    UNITS.forEach(k => days[side.seat].fellAway[k] += side[k] - side.left[k]);
    Object.assign(side.army, side.left, { loot: loads[i] });
  });
  if (home) UNITS.forEach(k => {
    home.next[k] = fought[0].left[k];
    home.fell[k] = fought[0][k] - fought[0].left[k];
  });
  return {
    site, town: holder, held,
    sides: fought.map((s, i) => ({ seat: s.seat, role: s.role, earned: s.seat === null ? 0 : won[i], soldiers: s.soldiers, scouts: s.scouts,
      lost: Object.fromEntries(UNITS.map(k => [k, s[k] - s.left[k]])), strength: s.strength,
      spotted: !!s.spotted, took: s.took || null, artifacts: s === winner ? taken : 0,
      home: s.army ? s.army.home : null }))
  };
}

// How many artifacts a town holds, or a site, is only for those who were in a position to see.
function asSeenBy(fought, seat) {
  const { held, ...report } = fought;
  const mine = fought.sides.find(s => s.seat === seat);
  // An army learns of artifacts by taking some, or at a site by standing with every guard dead.
  const dead = s => headcount(s) === headcount(s.lost);
  const cleared = fought.town === null && mine && !dead(mine) && fought.sides.every(s => s.role !== "defend" || dead(s));
  if (mine?.artifacts || cleared) report.left = held - fought.sides.reduce((sum, s) => sum + s.artifacts, 0);
  return hideScouts(report, seat);
}

// A town only learns of an attacker's scouts if it spotted them.
function hideScouts(fought, seat) {
  if (fought.town !== seat) return fought;
  return { ...fought, sides: fought.sides.map(s => s.role === "defend" || s.spotted || !s.scouts ? s
    : { ...s, scouts: 0, lost: { ...s.lost, scouts: 0 }, strength: s.strength - s.scouts * CONFIG.units.scouts.attack }) };
}

// Armies on their way to a town. A town can't see how big they are or what they mean to do.
// One-day attacks are fought the day they are sent, so they never show up here, nor do scouts sent alone.
export const incoming = (match, seat) => match.towns.flatMap((town, from) => town.state.armies
  .filter(a => !a.loot && a.soldiers && from !== seat && a.to === match.towns[seat].state.site)
  .map(a => ({ seat: from, arrive: a.arrive })))
  .sort((a, b) => a.arrive - b.arrive);

// A new highest score in the match, and who holds it. Only points are told: not what they are made of.
function scoreNews(best, towns) {
  const top = Math.max(...towns.map(t => score(t.state)));
  return top <= best ? [] : [{ score: top, seats: towns.flatMap((t, seat) => score(t.state) === top ? [seat] : []) }];
}

// All players' orders, one per seat, resolve at once. The old match is left unchanged.
// The seed only draws between two towns as close as each other who take the same offer.
export function resolveDay(match, orders, seed = match.seed) {
  if (match.over) return { match, reports: null, standings: null };
  const days = match.towns.map((town, seat) => {
    const own = orders[seat] || { upgrades: [], train: 0 };
    // An offer is taken on the terms it was posted with, whatever the order says.
    const accept = market(match, seat).filter(o => own.accept?.some(a => a.id === o.id));
    return startDay(town.state, { ...own, accept });
  });
  const sites = match.sites.map(s => s && { ...s });
  const guards = match.guards.map(g => g && { ...g });
  const { battles, scouting } = arrivals(match, days, sites, guards);
  const trading = deal(match, days, seed);
  const results = days.map(endDay);
  const { perDay, max } = CONFIG.siteResources;
  sites.forEach(s => s && Object.keys(s).forEach(r => s[r] = Math.min(max, s[r] + perDay)));
  guards.forEach(g => g && (g.guards = Math.min(g.full, g.guards + CONFIG.guards.regrow)));

  const over = match.day >= CONFIG.days;
  const next = {
    ...match, ...trading, seed, sites, guards,
    day: over ? match.day : match.day + 1,
    over,
    towns: match.towns.map((town, seat) => {
      const seen = { ...town.seen };
      const note = (site, what) => seen[site] = { ...seen[site], ...what };
      battles.forEach(b => {
        const mine = b.sides.find(s => s.seat === seat && s.role !== "defend");
        if (!mine) return;
        const defender = b.sides.find(s => s.role === "defend");
        const left = kind => defender ? defender[kind] - defender.lost[kind] : null;
        note(b.site, { visit: { day: match.day + 1, soldiers: left("soldiers"), scouts: left("scouts"),
          scoutsOnly: !mine.soldiers, took: Object.values(mine.took).reduce((a, c) => a + c, 0) } });
        const { left: relics } = asSeenBy(b, seat);
        if (relics !== undefined) note(b.site, { relics:
          { day: match.day + 1, artifacts: relics, guards: b.town === null ? left("soldiers") || 0 : null } });
      });
      scouting.filter(s => s.seat === seat).forEach(({ site, seat: _, ...found }) => {
        note(site, { scout: { day: match.day + 1, ...found } });
        if (found.artifacts !== undefined) note(site, { relics:
          { day: match.day + 1, artifacts: found.artifacts, guards: found.town === null ? found.guards : null } });
      });
      // What each town has set aside follows from the offers still open.
      const holds = trading.offers.filter(o => o.seat === seat)
        .map(o => ({ res: o.give, amount: o.amount, until: o.day + CONFIG.trade.days }));
      return { ...town, seen, state: { ...results[seat].state, holds } };
    })
  };
  const news = scoreNews(match.best, next.towns);
  if (news.length) next.best = news[0].score;
  const reports = results.map(({ report }, seat) => ({
    ...report,
    news,
    battles: battles.filter(b => b.sides.some(s => s.seat === seat)).map(b => asSeenBy(b, seat)),
    scouted: scouting.filter(s => s.seat === seat),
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
  market: market(match, seat),
  offers: myOffers(match, seat),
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
  score: score(state),
  size: townSize(population(state.levels))
}));

// Best first. Towns equal on every count share a place.
const TIE_BREAKS = ["score", "battle", "defense", "population", "resources"];
const compare = (a, b) => {
  const key = TIE_BREAKS.find(k => a[k] !== b[k]);
  return key ? b[key] - a[key] : 0;
};

export function standings(match) {
  const rows = match.towns.map(({ alias, strategy, state }, seat) => ({
    seat, alias, strategy,
    score: score(state),
    feat: state.levels.featSite,
    artifacts: artifactsOwned(state),
    might: battlePoints(state.battle),   // game points from battle
    battle: state.battle,               // all the battle points earned
    defense: defense(state),
    army: armySize(state),
    population: population(state.levels),
    resources: Object.values(state.resources).reduce((a, b) => a + b, 0)
  })).sort(compare);
  rows.forEach((row, i) => row.place = i && !compare(row, rows[i - 1]) ? rows[i - 1].place : i + 1);
  return rows;
}
