// Bot players. A bot is given a view holding only what a player in its seat would know (botView in match.js).
import { CONFIG } from "./config.js";
import { TILES, typeOf, produced, storageCap, population, queued, available, upgradeCost, checkUpgrade, checkTrain, resolveTown, armySize, freeToSend, protectedAmount, trip, soldierCost } from "./rules.js";
import { SITES } from "./map.js";

const FIELDS = TILES.filter(t => t.makes);

// Small differences between bots, so they don't all play the same match.
export function botTraits(strategy, random) {
  const between = (low, high) => low + Math.floor(random() * (high - low + 1));
  const first = between(4, 8);
  const second = first + between(5, 9);
  return {
    stageFrom: [first, second, second + between(6, 10)],   // earliest day it saves for each Feat stage
    fieldGoal: between(3, 4),                              // field level it builds up to
    fieldsUntil: between(14, 20),                          // last day it invests in fields
    barracksGoal: between(3, 5),                           // barracks level it wants before training hard
    focus: between(0, FIELDS.length - 1),                  // which field it favours
    // Used by some strategies only.
    armyFrom: between(4, 7),                               // first day it trains soldiers
    party: between(6, 10),                                 // smallest group a raider sends out
    boldness: between(8, 12) / 10                          // above 1, a raider takes bigger risks
  };
}

const grainMade = town => FIELDS.filter(t => t.makes === "grain").reduce((sum, t) => sum + produced(town.levels[t.id]), 0);

// Whether the grain lasts to the end of the match with these orders.
function fed(town, orders) {
  const nights = CONFIG.days - town.day + 1;
  const made = grainMade(town);
  const people = (population(town.levels) + orders.upgrades.length) * CONFIG.populationUpkeep;
  const tonight = Math.min(storageCap(town.levels.storage), available(town, orders).grain + made);
  return tonight + (nights - 1) * made - nights * people >= nights * (armySize(town) + orders.train) * CONFIG.soldier.upkeep;
}

// Trains one soldier at a time while `more` says so and they can be paid for and fed.
function trainWhile(town, orders, more) {
  while (more()) {
    if (checkTrain(town, orders).reason) return;
    orders.train++;
    if (!fed(town, orders)) { orders.train--; return; }
  }
}

// With an attack landing tonight, whatever raiders could take is better spent on soldiers.
function brace(town, orders, incoming) {
  if (!incoming.some(a => a.arrive === town.day + 1)) return;
  const safe = protectedAmount(town.levels.storage);
  trainWhile(town, orders, () => Object.keys(CONFIG.soldier.cost).every(r => available(town, orders)[r] > safe));
}

// The economy bot: fields and storage first, then the Feat, then levels and soldiers.
function economy({ town, incoming }, traits) {
  const orders = { upgrades: [], train: 0 };
  const featDone = () => town.levels.featSite + queued(orders, "featSite") >= CONFIG.featStages.length;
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

  // 1. The next Feat stage, once its day comes.
  const stage = town.levels.featSite;
  if (stage < CONFIG.featStages.length && town.day >= traits.stageFrom[stage]) {
    const cost = CONFIG.featStages[stage];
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

  // 4. Soldiers are the first tie-break after the Feat.
  const lastDay = town.day === CONFIG.days;
  if (lastDay) keep = {};
  if (featDone() || town.day > traits.fieldsUntil || lastDay) {
    // A better barracks makes every later soldier cheaper, and better farms feed more of them.
    if (town.day <= CONFIG.days - 4 && level("barracks") < traits.barracksGoal && !queued(orders, "barracks")) build("barracks");
    const eaten = (population(town.levels) * CONFIG.populationUpkeep) + armySize(town) * CONFIG.soldier.upkeep;
    if (town.day <= CONFIG.days - 6 && grainMade(town) - eaten < 20)
      FIELDS.filter(t => t.makes === "grain").sort((a, b) => level(a.id) - level(b.id)).some(t => build(t.id));

    // Train while the grain will last to the end of the match.
    trainWhile(town, orders, () => canSpend(soldierPrice(town)));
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

// ---------- Raider ----------
// What a raider thinks it would find at a site, and how many soldiers it expects to meet there.
function guess(view, site) {
  const { town, seen } = view;
  const known = seen[site];
  const other = view.towns.find(t => t.site === site);
  if (other) {
    // Garrisons grow as the match goes on. What it saw last is only the least there could be now.
    const usual = { small: 1, medium: 2, large: 3 }[other.size] * Math.max(0, town.day - 9);
    const soldiers = !known ? usual : town.day - known.day > 6 ? Math.max(usual, known.soldiers)
      : known.soldiers + (town.day - known.day) * 3;
    return { other, soldiers, goods: { small: 120, medium: 250, large: 400 }[other.size] };
  }
  const { perDay, max, startMax } = CONFIG.siteResources;
  // A site it has been to has only what has grown back since.
  const each = known ? Math.min(max, (town.day - known.day) * perDay) : Math.min(max, startMax / 2 + town.day * perDay);
  return { soldiers: 0, goods: each * 3 };
}

// The best place to send some of the soldiers at home, or null if nowhere is worth the walk.
// `busy` lists sites to leave alone.
function target(view, traits, spare, busy, townsOnly) {
  const { town, seen } = view;
  const { carry, attack, defense } = CONFIG.soldier;
  let best = null;
  SITES.forEach((_, site) => {
    if (site === town.site || busy.has(site)) return;
    const { days, arrive } = trip(town, site);
    if (days > 2 || arrive > CONFIG.days || town.day + 2 * days > CONFIG.days + 1) return;
    const { other, soldiers, goods } = guess(view, site);
    // A town is given a few days to fill up again before another raid.
    if (townsOnly && (!other || town.day - (seen[site]?.day ?? -9) < 4)) return;
    // Send enough to win comfortably and to carry what is there.
    const enough = other ? Math.ceil(soldiers * defense * 1.5 / (attack * traits.boldness)) : 0;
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

// The raider: the same town as an economy bot, but it trains early and sends its soldiers out.
function raider(view, traits) {
  const { town } = view;
  const orders = economy(view, traits);
  orders.march = [];
  // Soldiers it wants: more than its farms alone would suggest, since loot pays for them.
  const spareGrain = grainMade(town) - population(town.levels) * CONFIG.populationUpkeep;
  const wanted = Math.max(traits.party + 4, Math.floor(spareGrain / CONFIG.soldier.upkeep * 0.8));
  if (town.day >= traits.armyFrom) trainWhile(town, orders, () => armySize(town) + orders.train < wanted);

  // Those at home stay if an attack is about to land.
  if (view.incoming.some(a => a.arrive === town.day + 1)) return orders;
  // Picking on towns comes first, then filling up at empty sites.
  const busy = new Set(town.armies.filter(a => !a.loot).map(a => a.to));
  for (const townsOnly of [true, false]) {
    const spare = freeToSend(town, orders);
    if (spare < traits.party) break;
    const best = target(view, traits, spare, busy, townsOnly);
    if (!best) continue;
    orders.march.push({ to: best.to, soldiers: best.soldiers, intent: "loot" });
    busy.add(best.to);
  }
  return orders;
}

// ---------- Defender ----------
// The defender keeps a large garrison at home and never attacks.
function defender(view, traits) {
  const { town } = view;
  const orders = economy(view, traits);
  const garrison = Math.max(0, town.day - traits.armyFrom + 1) * 2;
  trainWhile(town, orders, () => armySize(town) + orders.train < garrison);
  return orders;
}

const soldierPrice = town => soldierCost(town.levels.barracks);

const STRATEGIES = { economy, raider, defender };
export const botOrders = (strategy, view, traits) => STRATEGIES[strategy](view, traits);
