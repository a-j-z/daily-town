// Town rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newState, resolveTown, checkUpgrade, available, produced, storageCap, typeOf, upgradeCost, unitCost } from "../js/rules.js";

const none = { upgrades: [], train: 0 };

test("a quiet day: two fields per resource, then the population eats", () => {
  const { state, report } = resolveTown(newState(), none);
  assert.deepEqual(state.resources, { wood: 180, stone: 180, grain: 171 });
  assert.equal(state.day, 2);
  assert.equal(report.army.deserted, 0);
});

test("orders are paid for, finish that day and leave the old state alone", () => {
  const before = newState();
  const orders = { upgrades: ["woodcutter1"], train: 2 };
  assert.deepEqual(available(before, orders), { wood: -10, stone: 30, grain: 80 });
  const { state } = resolveTown(before, { upgrades: ["woodcutter1"], train: 1 });
  assert.equal(state.levels.woodcutter1, 2);
  assert.equal(state.soldiers, 1);
  assert.equal(state.resources.wood, 100 - 70 - 20 + 110);
  assert.deepEqual(before, newState());
});

test("orders that can't be paid for are dropped", () => {
  const { state } = resolveTown(newState(), { upgrades: ["townCenter", "storage"], train: 9 });
  assert.equal(state.levels.townCenter, 1);   // costs 140, and only 100 is in store
  assert.equal(state.levels.storage, 2);
  assert.equal(state.soldiers, 1);   // 30 wood left is enough for one of the nine
});

test("anything over the storage limit is lost", () => {
  const full = { ...newState(), resources: { wood: 290, stone: 0, grain: 0 } };
  const { state, report } = resolveTown(full, none);
  assert.equal(state.resources.wood, 300);
  assert.equal(report.resources.find(r => r.res === "wood").lost, 70);
});

test("soldiers who can't be fed leave", () => {
  const hungry = { ...newState(), soldiers: 100, resources: { wood: 0, stone: 0, grain: 9 } };
  const { state, report } = resolveTown(hungry, none);
  assert.equal(state.soldiers, 40);   // 89 grain, 9 to the people, 2 a soldier
  assert.equal(report.army.deserted, 60);
});

test("the town center limits other buildings", () => {
  const state = newState();
  state.levels.farm1 = 3;
  state.resources = { wood: 300, stone: 300, grain: 300 };
  assert.match(checkUpgrade(state, none, "farm1").reason, /town center/);
});

test("production and storage grow by the same proportion each level", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(produced), [0, 40, 70, 125, 215, 375]);
  assert.deepEqual([1, 2, 3, 4].map(storageCap), [300, 525, 920, 1610]);
});

test("grain is eaten before the storage limit applies", () => {
  const full = { ...newState(), resources: { wood: 0, stone: 0, grain: 300 } };
  const { state, report } = resolveTown(full, none);
  const grain = report.resources.find(r => r.res === "grain");
  assert.equal(grain.popAte, 9);
  assert.equal(state.resources.grain, 300);   // 300 + 80 made − 9 eaten, then cut to 300
  assert.equal(grain.lost, 71);
});

test("nothing has a top level, and costs grow by the same proportion as production", () => {
  const { standard, townCenter } = { standard: typeOf("farm1"), townCenter: typeOf("townCenter") };
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(level => upgradeCost(standard, level).wood), [70, 125, 215, 375, 655, 1150]);
  assert.equal(upgradeCost(townCenter, 1).wood, 140);
  const state = newState();
  Object.assign(state.levels, { townCenter: 20, storage: 22, farm1: 19, barracks: 20 });
  state.resources = { wood: 1e9, stone: 1e9, grain: 1e9 };
  for (const id of ["farm1", "barracks", "townCenter"]) assert.equal(checkUpgrade(state, none, id).reason, null, id);
  assert.ok(Object.values(unitCost("soldiers", 30)).every(n => n >= 1), "soldiers never become free");
});
