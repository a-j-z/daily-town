// ---------- All game numbers ----------
export const CONFIG = {
  days: 30,
  start: { day: 1, resource: 100, buildingLevel: 1, featLevel: 0, soldiers: 0, scouts: 0, artifacts: 0 },
  // Both grow by the same proportion each level: base × growth^(level − 1), to the nearest 5.
  production: { base: 40, growth: 1.75 },   // per field a day
  tutorialResources: { wood: 200, stone: 200, grain: 100 },
  storage: { base: 300, growth: 1.75 },
  maxLevel: { field: 5, townCenter: 5 },
  levelsAboveTownCenter: 2,
  costWeight: 0.4,          // cost = base + level² × base × costWeight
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
  barracksDiscount: 0.10,   // off every unit, per barracks level above 1
  // Surviving scouts needed to see more than the first thing. At a town one scout sees who is home,
  // then come buildings and resources, then artifacts. At a site: its guards, its stores, artifacts.
  scouting: { detail: 3, artifacts: 5 },
  // Every site without a town has neutral guards, who fight like soldiers and grow back after losses.
  // A site with an artifact has a `lair` number of them. Any other has the lowest of `plainRolls`
  // rolls between the `plain` numbers, so usually few and now and then as many as a lair. Looters wipe
  // them out to the last only with `overrun` times their strength.
  guards: { lair: [5, 20], plain: [1, 15], plainRolls: 3, regrow: 1, overrun: 3 },
  // `carry` is the room one takes up in an army's load.
  artifacts: { count: 8, carry: 100 },
  // Every site without a town gathers wood, stone and grain, and can be looted.
  siteResources: { startMax: 100, perDay: 20, max: 300 },
  featStages: [
    { wood: 200, stone: 200, grain: 100 },
    { wood: 400, stone: 400, grain: 200 },
    { wood: 800, stone: 800, grain: 400 }
  ],
  featArtifacts: [0, 1, 2],   // artifacts that must be at home to order each stage. They aren't used up.
  map: { sites: 96, townSpacing: 45, degreesPerDay: 60 },   // degrees of arc
  townSize: { medium: 17, large: 28 },   // population where a town looks bigger from the map
  // A match: my town is the first seat, and each bot here takes one of the others.
  bots: ["economy", "economy", "raider", "raider", "defender", "hunter", "hunter"],
  extraBot: "defender",   // takes my seat in bot-only matches
  aliases: ["Acorn", "Bramble", "Clover", "Ember", "Fennel", "Hazel", "Indigo", "Juniper",
    "Kestrel", "Larkspur", "Marigold", "Nutmeg", "Otter", "Pebble", "Quill", "Rowan",
    "Saffron", "Sorrel", "Thistle", "Umber", "Willow", "Yarrow"]
};
