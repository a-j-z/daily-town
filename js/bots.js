// Bot players. A bot is given a view holding only what a player in its seat would know (botView in match.js).
import { CONFIG } from "./config.js";
import { TILES, TRAINING, typeOf, produced, storageCap, population, queued, available, upgradeCost, checkUpgrade, checkTrain, checkOffer, checkAccept, askRange, resolveTown, armySize, away, artifactsOwned, upkeepOf, freeToSend, trip, unitCost, guardsSeen, guardsBy, isFeat, battleCost, battlePoints } from "./rules.js";
import { SITES } from "./map.js";
import { fight } from "./combat.js";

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
    explorers: between(8, 11),                             // scouts a hunter keeps for searching
    asks: between(9, 11) / 10,                             // what it asks for its goods, per 1 given
    pays: between(10, 14) / 10                             // the most it pays for 1 of another's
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

// ---------- Trade ----------
const WORTH = 40;   // bots don't bother moving less than this
const BARGAIN = 0.75, CHEAPEST = 0.6;   // prices, per 1 received and per 1 given
const tens = n => Math.floor(n / 10) * 10;

// Swaps what the town has too much of for what it is short of: short of the Feat stage it is saving
// for, or else of an even mix. It takes offers first, and posts one of its own if still short.
function trade({ town, market, offers }, orders, saving, traits) {
  if (town.day >= CONFIG.days - 1) return;
  const names = Object.keys(town.resources);
  const left = available(town, orders);
  const coming = r => town.shipments.reduce((sum, s) => sum + (s.res === r ? s.amount : 0), 0);
  const have = Object.fromEntries(names.map(r => [r, left[r] + coming(r)]));
  const mean = names.reduce((sum, r) => sum + have[r], 0) / names.length;
  // Above 0 it can spare that much, below 0 it is short of that much.
  const spare = Object.fromEntries(names.map(r => [r, have[r] - (saving[r] ?? mean)]));
  const cap = storageCap(town.levels.storage);
  const hungry = () => !fed(town, orders);
  const starving = hungry();   // already, before trading

  for (const offer of market) {
    const { give, amount, want, ask, days } = offer;
    if (days > 2 || town.day + days > CONFIG.days || ask > amount * traits.pays) continue;
    // It takes what it is short of, or a real bargain in something it isn't drowning in.
    const needs = spare[give] <= -Math.min(WORTH, amount);
    const bargain = ask <= amount * BARGAIN && spare[give] < WORTH;
    if (!(needs || bargain) || spare[want] < ask || have[give] + amount > cap) continue;
    if (checkAccept(town, orders, offer)) continue;
    orders.accept.push(offer);
    if (!starving && hungry()) { orders.accept.pop(); continue; }
    spare[give] += amount;
    spare[want] -= ask;
    have[give] += amount;
  }

  if (offers.length) return;   // one of its own at a time
  const ranked = [...names].sort((a, b) => spare[b] - spare[a]);
  const give = ranked[0], want = ranked[ranked.length - 1];
  const amount = tens(Math.min(CONFIG.trade.max, spare[give], -spare[want]));
  if (amount < WORTH) return;
  const [low, high] = askRange(amount);
  // With others already offering the same swap, it asks less than the best of them.
  const rival = Math.min(...market.filter(o => o.give === give && o.want === want).map(o => o.ask / o.amount));
  const rate = Math.max(CHEAPEST, Math.min(traits.asks, rival - 0.1));
  const offer = { give, amount, want, ask: Math.max(low, Math.min(high, tens(amount * rate))) };
  if (checkOffer(town, orders, offer)) return;
  orders.offer = offer;
  if (!starving && hungry()) orders.offer = null;
}

// Whether the next Feat stage is one to save for: its day has come, and what the town makes by the
// last day covers it.
function worthSaving(town, traits) {
  const stage = town.levels.featSite;
  if (town.day < traits.stageFrom[Math.min(stage, 2)]) return false;
  const nights = CONFIG.days - town.day;
  const eaten = population(town.levels) * CONFIG.populationUpkeep + upkeepOf(town);
  return Object.entries(upgradeCost(FEAT, stage)).every(([r, n]) => {
    const made = FIELDS.filter(t => t.makes === r).reduce((sum, t) => sum + produced(town.levels[t.id]), 0);
    return town.resources[r] + nights * Math.max(0, made - (r === "grain" ? eaten : 0)) >= n;
  });
}

// The town itself: fields and storage first, then the Feat, then levels and soldiers.
function develop(view, traits) {
  const { town, incoming } = view;
  const orders = { upgrades: [], train: 0, trainScouts: 0, offer: null, accept: [] };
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

  // Trade before the rest is spent on soldiers.
  trade(view, orders, keep, traits);

  // 4. Strength at home breaks ties when points and battle points are level.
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

// ---------- Battle points ----------
// How a plan of attack is weighed, in resources: what a game point is worth to a bot, what it makes of
// loot, and what a soldier costs it. Late in the match a soldier lost is hardly missed: ties go to battle points first.
const POINT = 1500, LOOT = 0.5, SOLDIER = 35, SPENT = 10, LAST_DAYS = 3;
// A raider fights often, so it is pickier about what each fight is worth.
const RAIDER = { margin: 300, soldier: 60 };

// Game points from battle, counting the way to the next one.
const progress = battle => {
  const n = battlePoints(battle);
  return n + (battle - battleCost(n)) / (battleCost(n + 1) - battleCost(n));
};

// The best town to attack with up to `spare` soldiers, for the battle points and loot it would bring,
// or null if none is worth more than `margin`. Only towns seen in the last few days are considered.
function strike(view, orders, spare, { margin, soldier = SOLDIER }) {
  const { town, seen } = view;
  const { carry, defense } = CONFIG.units.soldiers;
  const busy = headed(town, orders);
  const cost = town.day > CONFIG.days - LAST_DAYS ? SPENT : soldier;
  let best = null;
  for (const { seat, site } of view.towns) {
    if (seat === view.seat || busy.has(site)) continue;
    const { days, arrive, home } = trip(town, site);
    if (days > 2 || arrive > CONFIG.days) continue;
    const { visit, scout } = seen[site] || {};
    if (![scout, visit].some(x => x && x.soldiers != null && town.day - x.day <= 4)) continue;
    const guessed = guess(view, site);
    const defenders = Math.ceil(guessed.soldiers * 1.15);
    // A town raided lately has had little time to fill up again.
    const age = visit && !visit.scoutsOnly ? town.day - visit.day : 9;
    const goods = home > CONFIG.days ? 0 : Math.min(guessed.goods, age * 150);
    const sizes = [1.1, 1.5, 2, 3].map(x => Math.ceil(defenders * x) + 2).concat(Math.ceil(goods / carry), spare);
    for (const n of new Set(sizes.map(size => Math.min(spare, size)))) {
      if (n < 1) continue;
      for (const intent of ["loot", "conquer"]) {
        const [held, mine] = fight([{ role: "defend", soldiers: defenders }, { role: intent, soldiers: n }]);
        const earned = (defenders - held.left.soldiers) * defense;
        const value = POINT * (progress(town.battle + earned) - progress(town.battle))
          + LOOT * Math.min(goods, mine.left.soldiers * carry) - cost * (n - mine.left.soldiers);
        const rate = value / (days + 0.5);
        if (value > margin && (!best || rate > best.rate)) best = { to: site, soldiers: n, intent, rate };
      }
    }
  }
  return best;
}

// What an economy, hunter or builder bot does about battle points: attacks a town it has seen when
// the trade is good enough, and then has a look at another.
function campaign(view, orders, traits, margin) {
  const { town } = view;
  if (town.day < traits.armyFrom || threatened(view)) return;
  const best = strike(view, orders, freeToSend(town, orders), { margin });
  if (best) orders.march.push({ to: best.to, soldiers: best.soldiers, scouts: 0, intent: best.intent });
  // Scouting pays once there is an army to use what is seen.
  if (armySize(town) < 15) return;
  const party = CONFIG.scouting.detail;
  if (town.scouts + away(town, "scouts") + orders.trainScouts < party) trainWhile(town, orders,
    () => town.scouts + away(town, "scouts") + orders.trainScouts < party, "scouts");
  const scouts = Math.min(party, freeToSend(town, orders, null, "scouts"));
  const site = scouts >= party ? unwatched(view, headed(town, orders)) : null;
  if (site != null) orders.march.push({ to: site, soldiers: 0, scouts, intent: "loot" });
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
  campaign(view, orders, traits, 200);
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
  campaign(view, orders, traits, 200);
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

// The best empty site to send some of the soldiers at home to, or null if none is worth the walk.
// `busy` lists sites to leave alone.
function target(view, traits, spare, busy) {
  const { town, seen } = view;
  const { carry, attack, defense } = CONFIG.units.soldiers;
  let best = null;
  SITES.forEach((_, site) => {
    if (site === town.site || busy.has(site)) return;
    const { days, arrive } = trip(town, site);
    if (days > 2 || arrive > CONFIG.days || town.day + 2 * days > CONFIG.days + 1) return;
    const { other, soldiers, goods } = guess(view, site);
    if (other) return;
    // Send enough to win comfortably and to carry what is there.
    const enough = Math.ceil(soldiers * defense * 1.5 / (attack * traits.boldness));
    const n = Math.min(spare, Math.max(traits.party, enough, Math.ceil(goods / carry)));
    if (n < Math.max(1, enough)) return;
    const S = n * attack, E = soldiers * defense;
    const lost = E ? n * E * E / (S * S + E * E) : 0;
    const haul = Math.min(goods, (n - lost) * carry);
    const score = (haul - lost * 30) / (days + 0.3) - n;
    if (haul >= 60 && (!best || score > best.score)) best = { to: site, soldiers: n, score };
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
  // Picking on towns comes first, for battle points and loot, then filling up at empty sites.
  for (let armies = 0; armies < 2; armies++) {
    const best = strike(view, orders, freeToSend(town, orders) - (saving || 0), RAIDER);
    if (!best) break;
    orders.march.push({ to: best.to, soldiers: best.soldiers, scouts: 0, intent: best.intent });
  }
  const busy = headed(town, orders);
  const spare = freeToSend(town, orders) - (saving || 0);
  const best = spare >= traits.party && target(view, traits, spare, busy);
  if (best) {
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
// The defender keeps a large garrison at home, with scouts to catch spies. It never attacks towns (in
// bot matches it wins more by waiting for attackers, whose dead earn it battle points), but goes after
// unclaimed artifacts anywhere on the map.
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
// Cares most about Feat stages: fields first, then stage after stage. It never goes after artifacts,
// but with soldiers to spare it takes a good fight for the battle points.
function builder(view, traits) {
  const orders = develop(view, { ...traits, fieldGoal: 4, fieldsUntil: 15,
    stageFrom: [14, 16, 18].map(day => day + traits.focus % 3) });
  orders.march = [];
  campaign(view, orders, traits, 0);
  return orders;
}

const STRATEGIES = { economy, builder, raider, defender, hunter };
export const botOrders = (strategy, view, traits) => STRATEGIES[strategy](view, traits);
