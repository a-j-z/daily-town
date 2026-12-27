// Bot players. A bot is given only its own town, which is all a player can see so far.
import { CONFIG } from "./config.js";
import { TILES, typeOf, produced, storageCap, population, queued, available, upgradeCost, checkUpgrade, checkTrain, resolveTown } from "./rules.js";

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
    focus: between(0, FIELDS.length - 1)                   // which field it favours
  };
}

// The economy bot: fields and storage first, then the Feat, then levels and soldiers.
function economy(town, traits) {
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
  const grainMade = FIELDS.filter(t => t.makes === "grain").reduce((sum, t) => sum + produced(town.levels[t.id]), 0);
  if (featDone() || town.day > traits.fieldsUntil || lastDay) {
    // A better barracks makes every later soldier cheaper, and better farms feed more of them.
    if (town.day <= CONFIG.days - 4 && level("barracks") < traits.barracksGoal && !queued(orders, "barracks")) build("barracks");
    const eaten = (population(town.levels) * CONFIG.populationUpkeep) + town.soldiers * CONFIG.soldier.upkeep;
    if (town.day <= CONFIG.days - 6 && grainMade - eaten < 20)
      FIELDS.filter(t => t.makes === "grain").sort((a, b) => level(a.id) - level(b.id)).some(t => build(t.id));

    // Train while the grain will last to the end of the match.
    const nights = CONFIG.days - town.day + 1;
    const fed = () => {
      const people = (population(town.levels) + orders.upgrades.length) * CONFIG.populationUpkeep;
      const tonight = Math.min(storageCap(town.levels.storage), available(town, orders).grain + grainMade);
      return tonight + (nights - 1) * grainMade - nights * people >= nights * (town.soldiers + orders.train) * CONFIG.soldier.upkeep;
    };
    while (true) {
      const { cost, reason } = checkTrain(town, orders);
      if (reason || !canSpend(cost)) break;
      orders.train++;
      if (!fed()) { orders.train--; break; }
    }
  }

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

const STRATEGIES = { economy };
export const botOrders = (strategy, town, traits) => STRATEGIES[strategy](town, traits);
