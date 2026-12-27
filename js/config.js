// ---------- All game numbers ----------
export const CONFIG = {
  days: 30,
  start: { day: 1, resource: 100, buildingLevel: 1, featLevel: 0, soldiers: 0 },
  production: { base: 40, perLevel: 30 },   // per field
  tutorialResources: { wood: 200, stone: 200, grain: 100 },
  storage: { base: 300, perLevel: 200 },
  maxLevel: { field: 5, townCenter: 5 },
  levelsAboveTownCenter: 2,
  costWeight: 0.4,          // cost = base + level² × base × costWeight
  populationUpkeep: 1,      // grain per person per day
  upgradeCost: {              // base prices
    standard: { wood: 50, stone: 50 },
    townCenter: { wood: 100, stone: 100 }
  },
  soldier: { cost: { wood: 20, grain: 10 }, upkeep: 2, barracksDiscount: 0.10 },
  featStages: [
    { wood: 200, stone: 200, grain: 100 },
    { wood: 400, stone: 400, grain: 200 },
    { wood: 800, stone: 800, grain: 400 }
  ],
  // A match: my town is the first seat, and each bot here takes one of the others.
  bots: ["economy", "economy", "economy", "economy", "economy", "economy", "economy"],
  aliases: ["Acorn", "Bramble", "Clover", "Ember", "Fennel", "Hazel", "Indigo", "Juniper",
    "Kestrel", "Larkspur", "Marigold", "Nutmeg", "Otter", "Pebble", "Quill", "Rowan",
    "Saffron", "Sorrel", "Thistle", "Umber", "Willow", "Yarrow"]
};
