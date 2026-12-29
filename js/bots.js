// Bot players. A bot is given a view holding only what a player in its seat would know (botView in match.js).
import { CONFIG } from "./config.js";
import { TILES, TRAINING, typeOf, produced, storageCap, population, queued, available, upgradeCost, checkUpgrade, checkTrain, resolveTown, armySize, away, artifactsOwned, upkeepOf, freeToSend, trip, unitCost, guardsSeen, guardsBy, featLimit, isFeat } from "./rules.js";
import { SITES } from "./map.js";

const FIELDS = TILES.filter(t => t.makes);

// Small differences between bots, so they don't all play the same match.
export function botTraits(strategy, random) {
  const between = (low, high) => low + Math.floor(random() * (high - low + 1));
  const first = between(4, 8);
  const second = first + between(5, 9);
  return {
    stageFrom: [first, second, second + between(6, 10)],   // earliest day it saves for stages 1, 2, and 3 onwards
    fieldGoal: between(4, 5),                              // field level it builds up to
    fieldsUntil: between(14, 20),                          // last day it invests in fields
    barracksGoal: between(3, 5),                           // barracks level it wants before training hard
    focus: between(0, FIELDS.length - 1),                  // which field it favours
    // Used by some strategies only.
    armyFrom: between(4, 7),                               // first day it trains soldiers
    party: between(6, 10),                                 // smallest group a raider sends out
    boldness: between(8, 12) / 10,                         // above 1, a raider takes bigger risks
    scoutParty: between(3, 4),                             // scouts a raider sends to look at a town
    watch: between(2, 4),                                  // scouts a defender keeps at home
    pushFrom: between(7, 12),                              // day an economy or raider town goes after artifacts
    explorers: between(8, 11)                              // scouts a hunter keeps for searching
  };
}

const grainMade = town => FIELDS.filter(t => t.makes === "grain").reduce((sum, t) => sum + produced(town.levels[t.id]), 0);

// Whether the grain lasts to the end of the match with these orders.
function fed(town, orders) {
  const nights = CONFIG.days - town.day + 1;
  const made = grainMade(town);
  const people = (population(town.levels) + orders.upgrades.length) * CONFIG.populationUpkeep;
  const units = upkeepOf(town) + orders.train * CONFIG.units.soldiers.upkeep
    + (orders.trainScouts || 0) * CONFIG.units.scouts.upkeep;
  const spare = made - people - units;   // grain gained or lost a night
  const tonight = Math.min(storageCap(town.levels.storage), available(town, orders).grain + spare);
  return tonight + (nights - 1) * spare >= 0;
}

// Trains one unit at a time while `more` says so and they can be paid for and fed.
function trainWhile(town, orders, more, kind = "soldiers") {
  const key = TRAINING[kind];
  while (more()) {
    if (checkTrain(town, orders, 1, kind).reason) return;
    orders[key]++;
    if (!fed(town, orders)) { orders[key]--; return; }
  }
}

// With an attack landing tonight, whatever raiders could take is better spent on soldiers.
function brace(town, orders, incoming) {
  if (incoming.some(a => a.arrive === town.day + 1)) trainWhile(town, orders, () => true);
}

const FEAT = TILES.find(isFeat);

// Whether the next Feat stage is one to save for: its day has come, and what the town makes by the
// last day covers it.
function worthSaving(town, traits) {
  const stage = town.levels.featSite;
  if (stage >= featLimit() || town.day < traits.stageFrom[Math.min(stage, 2)]) return false;
  const nights = CONFIG.days - town.day;
  const eaten = population(town.levels) * CONFIG.populationUpkeep + upkeepOf(town);
  return Object.entries(upgradeCost(FEAT, stage)).every(([r, n]) => {
    const made = FIELDS.filter(t => t.makes === r).reduce((sum, t) => sum + produced(town.levels[t.id]), 0);
    return town.resources[r] + nights * Math.max(0, made - (r === "grain" ? eaten : 0)) >= n;
  });
}

// The town itself: fields and storage first, then the Feat, then levels and soldiers.
function develop({ town, incoming }, traits) {
  const orders = { upgrades: [], train: 0, trainScouts: 0 };
  const level = id => town.levels[id] + queued(orders, id);
  let keep = {};   // resources being saved for the next Feat stage

  const canSpend = (cost, left = available(town, orders)) =>
    Object.entries(cost).every(([r, n]) => left[r] - n >= (keep[r] || 0));
  const can = id => {
    const { cost, reason } = checkUpgrade(town, orders, id);
    return !reason && canSpend(cost);
  };
  // Order a building, or the town center if that is what holds it back.
  const build = id => {
    const blocked = typeOf(id).type !== "townCenter" && level(id) >= town.levels.townCenter + CONFIG.levelsAboveTownCenter;
    const target = blocked && !queued(orders, "townCenter") ? "townCenter" : id;
    if (!can(target)) return false;
    orders.upgrades.push(target);
    return true;
  };

  // 1. The next Feat stage, which is a point.
  if (worthSaving(town, traits)) {
    const cost = upgradeCost(FEAT, town.levels.featSite);
    if (Math.max(...Object.values(cost)) > storageCap(town.levels.storage)) {
      build("storage");
      keep = cost;
    } else if (can("featSite")) orders.upgrades.push("featSite");
    else keep = cost;
  }

  // 2. Fields, scarcest resource first.
  if (town.day <= traits.fieldsUntil) {
    for (let more = true; more;) {
      const left = available(town, orders);
      more = FIELDS.map((t, i) => ({ t, rank: level(t.id) * 1000 + left[t.makes] - (i === traits.focus ? 1500 : 0) }))
        .filter(({ t }) => level(t.id) < traits.fieldGoal)
        .sort((a, b) => a.rank - b.rank)
        .some(({ t }) => build(t.id));
    }
  }

  // 3. More storage if anything would spill over tonight.
  if (resolveTown(town, orders).report.resources.some(r => r.lost) && !queued(orders, "storage")) build("storage");

  // 4. Strength at home is the first tie-break after points.
  const lastDay = town.day === CONFIG.days;
  if (lastDay) keep = {};
  if (town.day > traits.fieldsUntil || lastDay) {
    // A better barracks makes every later soldier cheaper, and better farms feed more of them.
    if (town.day <= CONFIG.days - 4 && level("barracks") < traits.barracksGoal && !queued(orders, "barracks")) build("barracks");
    const eaten = (population(town.levels) * CONFIG.populationUpkeep) + upkeepOf(town);
    if (town.day <= CONFIG.days - 6 && grainMade(town) - eaten < 20)
      FIELDS.filter(t => t.makes === "grain").sort((a, b) => level(a.id) - level(b.id)).some(t => build(t.id));

    // Train while the grain will last to the end of the match.
    trainWhile(town, orders, () => canSpend(unitCost("soldiers", town.levels.barracks)));
  }
  brace(town, orders, incoming);

  // 5. On the last day, population is next: the cheapest levels, as long as every soldier still eats.
  if (lastDay) {
    const price = id => Object.values(upgradeCost(typeOf(id), level(id))).reduce((a, b) => a + b, 0);
    const addIfFed = t => {
      if (!can(t.id)) return false;
      orders.upgrades.push(t.id);
      if (!resolveTown(town, orders).report.army.deserted) return true;
      orders.upgrades.pop();
      return false;
    };
    while (TILES.filter(t => t.type !== "featSite").sort((a, b) => price(a.id) - price(b.id)).some(addIfFed));
  }
  return orders;
}

// ---------- Artifacts ----------
// Where an army of this town's is already headed or ordered.
const headed = (town, orders) => new Set([...town.armies.filter(a => !a.loot).map(a => a.to), ...orders.march.map(m => m.to)]);

// Looks for artifacts among the empty sites within `maxDays` that five scouts haven't searched, nearest
// first. A site's guards don't hint at what it holds, so each takes a full party. `spare` is how many
// scouts it may use.
function explore(view, orders, maxDays, spare = Infinity) {
  const { town, seen } = view;
  const party = CONFIG.scouting.artifacts;
  let scouts = Math.min(spare, freeToSend(town, orders, null, "scouts"));
  const busy = headed(town, orders), towns = new Set(view.towns.map(t => t.site));
  SITES.map((_, site) => site)
    .filter(site => site !== town.site && !towns.has(site) && !busy.has(site) && !seen[site]?.relics)
    .map(site => ({ site, ...trip(town, site) }))
    .filter(t => t.days <= maxDays && t.home <= CONFIG.days)
    .sort((a, b) => a.days - b.days || a.site - b.site)
    .forEach(({ site }) => {
      if (scouts < party) return;
      orders.march.push({ to: site, soldiers: 0, scouts: party, intent: "loot" });
      scouts -= party;
    });
}

// Sends one scout to the nearest empty site whose guards haven't been counted.
function count(view, orders, maxDays) {
  const { town, seen } = view;
  const busy = headed(town, orders), towns = new Set(view.towns.map(t => t.site));
  const near = SITES.map((_, site) => site)
    .filter(site => site !== town.site && !towns.has(site) && !busy.has(site) && !guardsSeen(seen[site]))
    .map(site => ({ site, ...trip(town, site) }))
    .filter(t => t.days <= maxDays && t.home <= CONFIG.days)
    .sort((a, b) => a.days - b.days || a.site - b.site)[0];
  if (near) orders.march.push({ to: near.site, soldiers: 0, scouts: 1, intent: "loot" });
}

// Scouts an economy or raider town searches with: a party, and a few to count guards.
const SEARCHERS = CONFIG.scouting.artifacts + 3;

// The places known to hold artifacts that are worth going to, cheapest first, with the soldiers needed.
function prizes(view, orders, { maxDays, towns }) {
  const { town, seen } = view;
  const busy = headed(town, orders);
  const each = CONFIG.artifacts.carry / CONFIG.units.soldiers.carry;
  return Object.entries(seen).flatMap(([key, { relics, scout, visit }]) => {
    const site = +key;
    if (!relics?.artifacts || busy.has(site) || site === town.site) return [];
    const other = view.towns.find(t => t.site === site);
    if (other && !towns) return [];
    const { days, arrive } = trip(town, site);
    if (days > maxDays || arrive > CONFIG.days) return [];
    let defenders;
    if (other) {
      const last = [scout, visit].filter(x => x && x.soldiers != null).sort((a, b) => b.day - a.day)[0];
      if (!last || town.day - last.day > 4) return [];
      defenders = last.soldiers + (town.day - last.day) * 3;
    } else defenders = guardsBy(guardsSeen(seen[site]), town.day);
    // A conquest costs about 1.2 soldiers per defender; enough must be left to carry.
    const soldiers = Math.ceil(defenders * 1.5) + each * relics.artifacts + 2;
    return [{ site, days, soldiers }];
  }).sort((a, b) => (a.soldiers + a.days * 8) - (b.soldiers + b.days * 8));
}

// Trains for the cheapest known prize, and sends for those that can be taken today. Returns how
// many soldiers the cheapest still needs, if none was sent for.
function fetch(view, orders, options, keepHome = 0) {
  const { town } = view;
  const list = prizes(view, orders, options);
  let sent = false;
  if (list.length) trainWhile(town, orders, () => armySize(town) + orders.train < list[0].soldiers + keepHome);
  for (const prize of list) {
    if (freeToSend(town, orders) - keepHome < prize.soldiers) continue;
    orders.march.push({ to: prize.site, soldiers: prize.soldiers, scouts: 0, intent: "conquer" });
    sent = true;
    if (options.once) break;
  }
  return sent || !list.length ? 0 : list[0].soldiers;
}

const threatened = view => view.incoming.some(a => a.arrive === view.town.day + 1);

// Some of a town's points may be artifacts; five scouts can tell. The highest scores are looked at first.
function peek(view, orders) {
  const { town, seen } = view;
  if (freeToSend(town, orders, null, "scouts") < CONFIG.scouting.artifacts) return;
  const busy = headed(town, orders);
  const rich = view.towns.filter(t => t.seat !== view.seat && t.score >= 2 && !busy.has(t.site)
    && town.day - (seen[t.site]?.scout?.day ?? -99) > 3 && trip(town, t.site).days <= 2)
    .sort((a, b) => b.score - a.score);
  if (rich.length) orders.march.push({ to: rich[0].site, soldiers: 0, scouts: CONFIG.scouting.artifacts, intent: "loot" });
}

// An economy or raider town's later push for artifacts, each a point. Returns null if it isn't pushing
// yet, and otherwise the soldiers it is saving up.
function push(view, orders, traits) {
  const { town } = view;
  if (town.day < traits.pushFrom) return null;
  trainWhile(town, orders, () => town.scouts + away(town, "scouts") + orders.trainScouts < SEARCHERS, "scouts");
  const saving = threatened(view) ? 0 : fetch(view, orders, { maxDays: 2, towns: true, once: true });
  peek(view, orders);
  explore(view, orders, 2);
  return saving;
}

// The economy bot: builds up its town, and goes after artifacts late.
function economy(view, traits) {
  const orders = develop(view, traits);
  orders.march = [];
  push(view, orders, traits);
  return orders;
}

// ---------- Artifact hunter ----------
// Searches early, claims what lies unguarded enough, and conquers holders it can beat.
function hunter(view, traits) {
  const { town } = view;
  const orders = develop(view, { ...traits, fieldGoal: 3 });
  orders.march = [];
  if (town.day >= 2)
    trainWhile(town, orders, () => town.scouts + away(town, "scouts") + orders.trainScouts < traits.explorers, "scouts");
  if (town.day >= traits.armyFrom)
    trainWhile(town, orders, () => armySize(town) + orders.train < 14 + town.day);
  if (!threatened(view)) fetch(view, orders, { maxDays: 2, towns: true });
  peek(view, orders);
  explore(view, orders, 2);
  return orders;
}

// ---------- Raider ----------
const total = resources => Object.values(resources).reduce((a, b) => a + b, 0);

// What a raider thinks it would find at a site, and how many soldiers it expects to meet there.
function guess(view, site) {
  const { town, seen } = view;
  const { visit, scout } = seen[site] || {};
  const other = view.towns.find(t => t.site === site);
  if (other) {
    // Garrisons grow as the match goes on. What it saw last is only the least there could be now.
    const usual = { small: 1, medium: 2, large: 3 }[other.size] * Math.max(0, town.day - 9);
    const last = [scout, visit].filter(x => x && x.soldiers != null).sort((a, b) => b.day - a.day)[0];
    const age = last && town.day - last.day;
    const soldiers = !last ? usual : age > 6 ? Math.max(usual, last.soldiers) : last.soldiers + age * 3;
    // A recent look at their stores beats a guess from their size.
    const goods = scout?.resources && town.day - scout.day <= 3 ? total(scout.resources) + (town.day - scout.day) * 100
      : { small: 240, medium: 450, large: 700 }[other.size];
    return { other, soldiers, goods };
  }
  const { perDay, max, startMax } = CONFIG.siteResources;
  // A site it has been to has only what has grown back since.
  const since = visit ? town.day - visit.day : null;
  const each = since != null ? Math.min(max, since * perDay) : Math.min(max, startMax / 2 + town.day * perDay);
  // Guards it hasn't counted are taken to be about average.
  const [few, many] = CONFIG.guards.range;
  const usual = Math.round((few + many) / 2);
  const known = guardsSeen(seen[site]), holds = seen[site]?.relics?.artifacts;
  // A site it has counted, with no artifact known, isn't assumed to have grown past the usual number.
  const soldiers = !known ? usual : holds ? guardsBy(known, town.day)
    : Math.min(guardsBy(known, town.day), Math.max(known.count, usual));
  return { soldiers, goods: each * 3 };
}

// The best place to send some of the soldiers at home, or null if nowhere is worth the walk.
// `busy` lists sites to leave alone.
function target(view, traits, spare, busy, townsOnly) {
  const { town, seen } = view;
  const { carry, attack, defense } = CONFIG.units.soldiers;
  let best = null;
  SITES.forEach((_, site) => {
    if (site === town.site || busy.has(site)) return;
    const { days, arrive } = trip(town, site);
    if (days > 2 || arrive > CONFIG.days || town.day + 2 * days > CONFIG.days + 1) return;
    const { other, soldiers, goods } = guess(view, site);
    // A town is given a few days to fill up again before another raid.
    const last = seen[site]?.visit;
    if (townsOnly && (!other || (last && !last.scoutsOnly && town.day - last.day < 4))) return;
    // Send enough to win comfortably and to carry what is there.
    const enough = Math.ceil(soldiers * defense * 1.5 / (attack * traits.boldness));
    const n = Math.min(spare, Math.max(traits.party, enough, Math.ceil(goods / carry)));
    if (n < Math.max(1, enough)) return;
    const S = n * attack, E = soldiers * defense;
    const lost = E ? n * E * E / (S * S + E * E) : 0;
    const haul = Math.min(goods, (n - lost) * carry);
    const score = (haul - lost * 30) / (days + 0.3) - n;
    // Raiding a town is worth a few soldiers, but not many.
    if ((townsOnly ? haul >= lost * 15 : haul >= 60) && (!best || score > best.score)) best = { to: site, soldiers: n, score };
  });
  return best;
}

// The nearest town that hasn't been looked at lately, or null.
function unwatched(view, busy) {
  const { town, seen } = view;
  return view.towns.map(t => t.site)
    .filter(site => site !== town.site && !busy.has(site) && town.day - (seen[site]?.scout?.day ?? -99) > 5)
    .map(site => ({ site, ...trip(town, site) }))
    .filter(t => t.days <= 2 && t.home <= CONFIG.days)
    .sort((a, b) => a.days - b.days || (seen[a.site]?.scout?.day ?? 0) - (seen[b.site]?.scout?.day ?? 0))[0]?.site ?? null;
}

// The raider: the same town as an economy bot, but it trains early, scouts and sends its soldiers out.
function raider(view, traits) {
  const { town } = view;
  const orders = develop(view, traits);
  orders.march = [];
  // Soldiers it wants: more than its farms alone would suggest, since loot pays for them.
  const spareGrain = grainMade(town) - population(town.levels) * CONFIG.populationUpkeep;
  const wanted = Math.max(traits.party + 4, Math.floor(spareGrain / CONFIG.units.soldiers.upkeep * 0.8));
  if (town.day >= traits.armyFrom) {
    trainWhile(town, orders, () => town.scouts + away(town, "scouts") + orders.trainScouts < traits.scoutParty, "scouts");
    trainWhile(town, orders, () => armySize(town) + orders.train < wanted);
  }

  // Until it goes after artifacts, a spare scout counts the guards somewhere near, to find
  // sites worth raiding.
  const saving = push(view, orders, traits);
  const searching = saving !== null;
  if (!searching && freeToSend(town, orders, null, "scouts") > 0) count(view, orders, 2);
  // Those at home stay if an attack is about to land.
  if (threatened(view)) return orders;
  // Picking on towns comes first, then filling up at empty sites.
  const busy = headed(town, orders);
  for (const townsOnly of [true, false]) {
    const spare = freeToSend(town, orders) - (saving || 0);
    if (spare < traits.party) break;
    const best = target(view, traits, spare, busy, townsOnly);
    if (!best) continue;
    orders.march.push({ to: best.to, soldiers: best.soldiers, scouts: 0, intent: "loot" });
    busy.add(best.to);
  }
  // Then a look at a town it isn't raiding today, unless its scouts are wanted for artifacts.
  const scouts = freeToSend(town, orders, null, "scouts");
  if (!searching && scouts >= CONFIG.scouting.detail) {
    town.armies.forEach(a => { if (!a.loot) busy.add(a.to); });
    const site = unwatched(view, busy);
    if (site != null) orders.march.push({ to: site, soldiers: 0, scouts, intent: "loot" });
  }
  return orders;
}

// ---------- Defender ----------
// The defender keeps a large garrison at home, with scouts to catch spies. It never attacks
// towns, but goes after unclaimed artifacts anywhere on the map.
function defender(view, traits) {
  const { town } = view;
  const orders = develop(view, traits);
  orders.march = [];
  if (town.day >= traits.armyFrom)
    trainWhile(town, orders, () => town.scouts + orders.trainScouts < traits.watch, "scouts");
  const garrison = Math.max(0, town.day - traits.armyFrom + 1) * 2;
  trainWhile(town, orders, () => armySize(town) + orders.train < garrison);
  if (town.day >= traits.armyFrom) {
    const far = 3;   // as far as the map goes
    // A quarter of the garrison it has stays behind.
    if (!threatened(view)) fetch(view, orders, { maxDays: far, towns: false, once: true }, Math.floor(town.soldiers / 4));
    trainWhile(town, orders, () => town.scouts + away(town, "scouts") + orders.trainScouts < traits.watch + CONFIG.scouting.artifacts, "scouts");
    // The watch at home isn't sent searching.
    explore(view, orders, far, town.scouts - traits.watch);
  }
  return orders;
}

// ---------- Builder ----------
// Cares only about Feat stages: fields first, then stage after stage. It never goes after artifacts.
function builder(view, traits) {
  const orders = develop(view, { ...traits, fieldGoal: 4, fieldsUntil: 15,
    stageFrom: [14, 16, 18].map(day => day + traits.focus % 3) });
  orders.march = [];
  return orders;
}

const STRATEGIES = { economy, builder, raider, defender, hunter };
export const botOrders = (strategy, view, traits) => STRATEGIES[strategy](view, traits);
