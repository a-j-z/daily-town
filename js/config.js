// ---------- All game numbers ----------
export const CONFIG = {
  days: 30,
  start: { day: 1, resource: 100, buildingLevel: 1, featLevel: 0, soldiers: 0, scouts: 0, artifacts: 0 },
  // Both grow by the same proportion each level: base × growth^(level − 1), to the nearest 5.
  production: { base: 40, growth: 1.75 },   // per field a day
  tutorialResources: { wood: 200, stone: 200, grain: 100 },
  storage: { base: 300, growth: 1.75 },
  levelsAboveTownCenter: 2,   // no building has a top level; the town center holds the others to this
  // The first upgrade costs base × (1 + costWeight), and each one after `costGrowth` times the last,
  // to the nearest 5.
  costWeight: 0.4,
  costGrowth: 1.75,
  populationUpkeep: 1,      // grain per person per day
  upgradeCost: {              // base prices
    standard: { wood: 50, stone: 50 },
    townCenter: { wood: 100, stone: 100 }
  },
  // Trained at the barracks. `upkeep` is grain a day.
  units: {
    soldiers: { cost: { wood: 20, grain: 10 }, upkeep: 2, attack: 10, defense: 12, carry: 20 },
    scouts: { cost: { wood: 15, grain: 5 }, upkeep: 1, attack: 2, defense: 2, carry: 0 }
  },
  barracksDiscount: 0.10,   // off every unit's price, again for each barracks level above 1
  // Surviving scouts needed to see more than the first thing. At a town one scout sees who is home,
  // then come buildings and resources, then artifacts. At a site: its guards, its stores, artifacts.
  scouting: { detail: 3, artifacts: 5 },
  // Every site without a town has neutral guards, who fight like soldiers and grow back after losses.
  // Each starts with a number in `range`, whether or not it has an artifact, so the guards give nothing
  // away. Looters wipe them out to the last only with `overrun` times their strength.
  guards: { range: [1, 20], regrow: 1, overrun: 3 },
  // `carry` is the room one takes up in an army's load.
  artifacts: { count: 24, carry: 100 },
  // One resource for another. An offer gives up to `max` and asks `ratio` times as much of another
  // (from half to double). It can be taken for `days` days, starting the day after it is posted.
  trade: { max: 200, ratio: [0.5, 2], days: 3 },
  // Battle points come from killing: each unit that dies is worth the strength it fought with (defense
  // at home, attack away) to whoever killed it. The first game point takes `first` of them, and each one
  // after takes `step` more than the last: 300, 700, 1200, 1800, 2500 in all. `guards` is whether neutral
  // guards are worth anything.
  battle: { first: 300, step: 100, guards: false },
  // Every site without a town gathers wood, stone and grain, and can be looted.
  siteResources: { startMax: 100, perDay: 20, max: 300 },
  // The Feat has no set number of stages. Each costs `growth` times the one before (stage 3 is 1200 wood,
  // 1200 stone, 600 grain), so in the end what storage can hold is what stops it. Game points (each stage,
  // each artifact held, and those from battle) decide the match.
  feat: { cost: { wood: 300, stone: 300, grain: 150 }, growth: 2 },
  map: { sites: 96, townSpacing: 45, degreesPerDay: 60 },   // degrees of arc
  townSize: { medium: 17, large: 28 },   // population where a town looks bigger from the map
  // A match: my town is the first seat, and each bot here takes one of the others.
  bots: ["economy", "builder", "raider", "raider", "defender", "hunter", "hunter"],
  extraBot: "defender",   // takes my seat in bot-only matches
  aliases: ["Acorn", "Bramble", "Clover", "Ember", "Fennel", "Hazel", "Indigo", "Juniper",
    "Kestrel", "Larkspur", "Marigold", "Nutmeg", "Otter", "Pebble", "Quill", "Rowan",
    "Saffron", "Sorrel", "Thistle", "Umber", "Willow", "Yarrow"]
};
