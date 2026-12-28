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
  soldier: { cost: { wood: 20, grain: 10 }, upkeep: 2, barracksDiscount: 0.10, attack: 10, defense: 12, carry: 20 },
  // Of each resource, raiders can't take the first `base`, plus `perStorageLevel` for each storage level above 1.
  protected: { base: 100, perStorageLevel: 50 },
  // Every site without a town gathers wood, stone and grain, and can be looted.
  siteResources: { startMax: 100, perDay: 20, max: 300 },
  featStages: [
    { wood: 200, stone: 200, grain: 100 },
    { wood: 400, stone: 400, grain: 200 },
    { wood: 800, stone: 800, grain: 400 }
  ],
  map: { sites: 96, townSpacing: 45, degreesPerDay: 60 },   // degrees of arc
  townSize: { medium: 17, large: 28 },   // population where a town looks bigger from the map
  // A match: my town is the first seat, and each bot here takes one of the others.
  // Two of the economy bots are stand-ins until the artifact hunters arrive.
  bots: ["economy", "economy", "economy", "economy", "raider", "raider", "defender"],
  extraBot: "defender",   // takes my seat in bot-only matches
  aliases: ["Acorn", "Bramble", "Clover", "Ember", "Fennel", "Hazel", "Indigo", "Juniper",
    "Kestrel", "Larkspur", "Marigold", "Nutmeg", "Otter", "Pebble", "Quill", "Rowan",
    "Saffron", "Sorrel", "Thistle", "Umber", "Willow", "Yarrow"]
};
