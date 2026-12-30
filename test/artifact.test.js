import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { newState, resolveTown, checkUpgrade, featCost } from "../js/rules.js";
import { newMatch, resolveDay, standings, mapView } from "../js/match.js";
import { SITES, travelDays } from "../js/map.js";

// A match of people with nothing lying about, so each test places what it needs.
function quiet(seed = 1) {
  const match = newMatch(seed, Array(8).fill(null));
  for (const t of match.towns) Object.assign(t.state.resources, { wood: 100, stone: 100, grain: 200 });
  match.guards = match.sites.map(s => s && { artifacts: 0, guards: 0, full: 0 });
  return match;
}
const nearSite = match => SITES.findIndex((_, s) => match.sites[s] && travelDays(match.towns[0].state.site, s) === 1);
const lair = (guards, full = guards) => ({ artifacts: 1, guards, full });
const send = (to, soldiers, intent = "conquer", scouts = 0) => [{ upgrades: [], train: 0, march: [{ to, soldiers, scouts, intent }] }];
// A lair one day from me, and soldiers to send there.
function setup(guards, soldiers, stock = 0) {
  const match = quiet(), site = nearSite(match);
  match.guards[site] = lair(guards);
  match.sites[site] = { wood: stock, stone: stock, grain: stock };
  Object.assign(match.towns[0].state, { soldiers, scouts: 5 });
  return { match, site };
}

test("every empty site has guards, and the artifacts are scattered among them", () => {
  let doubled = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const { guards, sites } = newMatch(seed);
    assert.deepEqual(guards.map(g => !g), sites.map(s => !s), "guards wherever there is no town");
    const empty = guards.filter(Boolean);
    assert.equal(empty.reduce((sum, g) => sum + g.artifacts, 0), CONFIG.artifacts.count);
    doubled += empty.filter(g => g.artifacts > 1).length;
    for (const g of empty) {
      const [low, high] = CONFIG.guards.range;
      assert.equal(g.guards, g.full);
      assert.ok(g.full >= low && g.full <= high);
    }
  }
  assert.ok(doubled, "a site can get more than one");
});

test("a conquering army that beats the guards takes the artifact, at the cost of loot room", () => {
  const { match, site } = setup(10, 30, 200);
  const out = resolveDay(match, send(site, 30));
  const mine = out.reports[0].battles[0].sides.find(s => s.seat === 0);
  assert.equal(mine.artifacts, 1);
  assert.equal(mine.lost.soldiers, 7);    // 300 against 120: r = 0.4
  const load = Object.values(mine.took).reduce((a, b) => a + b, 0);
  assert.equal(load, 23 * 20 - 100);      // room for 360 after the artifact
  assert.deepEqual(out.match.guards[site], { artifacts: 0, guards: 1, full: 10 }, "the guards still come back");
  assert.equal(out.match.towns[0].state.artifacts, 0, "still on the way");
  const home = resolveDay(out.match, []);
  assert.equal(home.match.towns[0].state.artifacts, 1);
  assert.equal(home.reports[0].returned[0].artifacts, 1);
});

test("fewer than 5 survivors can't carry it, and the guards grow back 1 a day", () => {
  const { match, site } = setup(5, 8);
  const out = resolveDay(match, send(site, 8));   // 80 against 60: 2 survive
  const mine = out.reports[0].battles[0].sides.find(s => s.seat === 0);
  assert.equal(mine.artifacts, 0);
  assert.deepEqual(out.match.guards[site], { artifacts: 1, guards: 1, full: 5 });
  assert.deepEqual(out.match.towns[0].seen[site].relics, { day: 2, artifacts: 1, guards: 0 });
  const later = [1, 2, 3, 4, 5].reduce(m => resolveDay(m, []).match, out.match);
  assert.equal(later.guards[site].guards, 5);
});

const mineIn = out => out.reports[0].battles[0].sides.find(s => s.seat === 0);

test("looters take no artifact while a guard is left, and learn nothing of it", () => {
  const { match, site } = setup(10, 35);
  const out = resolveDay(match, send(site, 35, "loot"));   // 350 against 120: not quite 3 to 1
  assert.equal(mineIn(out).artifacts, 0);
  assert.equal(out.match.guards[site].artifacts, 1);
  assert.equal(out.match.guards[site].guards, 7);          // 6 left, and 1 grows back
  assert.equal(out.reports[0].battles[0].left, undefined);
  assert.equal(out.match.towns[0].seen[site].relics, undefined);
  assert.equal(out.match.towns[0].seen[site].visit.soldiers, 6);
});

test("looters with 3 times the guards' strength wipe them out and take the artifact", () => {
  const { match, site } = setup(10, 36);
  const out = resolveDay(match, send(site, 36, "loot"));   // 360 against 120
  assert.equal(out.reports[0].battles[0].sides[0].lost.soldiers, 10);
  assert.equal(mineIn(out).artifacts, 1);
  assert.equal(out.match.guards[site].artifacts, 0);
  assert.equal(out.match.towns[0].seen[site].relics.artifacts, 0);
});

test("of two looting armies the stronger takes the artifact, and neither of two equals", () => {
  const at = (mine, theirs) => {
    const { match, site } = setup(5, 0);
    [mine, theirs].forEach((soldiers, seat) => match.towns[seat].state.armies = [{ to: site, soldiers, scouts: 0,
      intent: "loot", sent: match.day, arrive: match.day + 1, home: match.day + 2, loot: null, artifacts: 0 }]);
    return resolveDay(match, []).reports[0].battles[0].sides.filter(s => s.role === "loot").map(s => s.artifacts);
  };
  assert.deepEqual(at(100, 90), [1, 0]);
  assert.deepEqual(at(100, 100), [0, 0]);
});

test("a wiped out army learns nothing of an artifact", () => {
  const { match, site } = setup(30, 5);
  const out = resolveDay(match, send(site, 5));
  assert.equal(out.reports[0].battles[0].left, undefined);
  assert.equal(out.match.towns[0].seen[site].relics, undefined);
});

test("scouts slip past guards; 1 counts them, 3 see the stores, 5 find the artifact", () => {
  const report = scouts => {
    const { match, site } = setup(12, 0, 50);
    const out = resolveDay(match, send(site, 0, "loot", scouts));
    assert.equal(out.reports[0].battles.length, 0);
    assert.equal(out.match.towns[0].state.armies[0].scouts, scouts);
    return { ...out.reports[0].scouted[0], memory: out.match.towns[0].seen[site] };
  };
  const one = report(1), three = report(3), five = report(5);
  assert.deepEqual([one.guards, one.resources, one.artifacts], [12, undefined, undefined]);
  assert.deepEqual([three.guards, three.resources, three.artifacts], [12, { wood: 50, stone: 50, grain: 50 }, undefined]);
  assert.deepEqual([five.guards, five.artifacts], [12, 1]);
  assert.equal(three.memory.relics, undefined);
  assert.deepEqual(five.memory.relics, { day: 2, artifacts: 1, guards: 12 });
});

// My town, and a neighbour one day away who holds artifacts.
function holder(artifacts, garrison) {
  for (let seed = 1; ; seed++) {
    const match = quiet(seed);
    const seat = match.towns.findIndex((t, i) => i && travelDays(match.towns[0].state.site, t.state.site) === 1);
    if (seat < 0) continue;
    Object.assign(match.towns[seat].state, { artifacts, soldiers: garrison });
    Object.assign(match.towns[0].state, { soldiers: 100, scouts: 5 });
    return { match, seat, site: match.towns[seat].state.site };
  }
}

test("a conquest takes as many of a town's artifacts as can be carried", () => {
  const { match, seat, site } = holder(3, 0);
  const out = resolveDay(match, send(site, 12));   // room for 240: two of them
  assert.equal(out.match.towns[seat].state.artifacts, 1);
  assert.equal(out.match.towns[0].state.armies[0].artifacts, 2);
  assert.equal(out.reports[seat].battles[0].sides[1].artifacts, 2);
  assert.equal(out.match.towns[0].seen[site].relics.artifacts, 1);
});

test("artifacts stay while any defender remains", () => {
  const { match, seat, site } = holder(1, 50);
  const out = resolveDay(match, send(site, 20));
  assert.equal(out.match.towns[seat].state.artifacts, 1);
  const raid = resolveDay(match, send(site, 100, "loot"));
  assert.equal(raid.match.towns[seat].state.artifacts, 1);
});

test("looters can carry an artifact out of a town where nobody is home", () => {
  const { match, seat, site } = holder(1, 0);
  const out = resolveDay(match, send(site, 10, "loot"));
  assert.equal(out.match.towns[seat].state.artifacts, 0);
  assert.equal(out.match.towns[0].state.armies[0].artifacts, 1);
});

test("a town's artifacts take 5 surviving scouts to see", () => {
  const { match, site } = holder(2, 0);
  assert.equal(resolveDay(match, send(site, 0, "loot", 4)).reports[0].scouted[0].artifacts, undefined);
  assert.equal(resolveDay(match, send(site, 0, "loot", 5)).reports[0].scouted[0].artifacts, 2);
});

test("Feat stages need no artifacts, double in price and go past 3", () => {
  assert.deepEqual(featCost(3), { wood: 1200, stone: 1200, grain: 600 });
  const state = newState();
  Object.assign(state.levels, { featSite: 3, storage: 7, townCenter: 5 });
  state.resources = { wood: 2400, stone: 2400, grain: 1200 };
  const built = resolveTown(state, { upgrades: ["featSite"], train: 0 }).state;
  assert.equal(built.levels.featSite, 4);
  // There is no last stage: only the town center and what storage holds are in the way.
  Object.assign(built.levels, { featSite: 9, storage: 14, townCenter: 12 });
  built.resources = { wood: 153600, stone: 153600, grain: 76800 };
  assert.equal(checkUpgrade(built, { upgrades: [], train: 0 }, "featSite").reason, null);
});

test("points are Feat stages plus artifacts, and with no battles ties go to defensive strength", () => {
  const match = quiet();
  match.towns[1].state.levels.featSite = 2;
  match.towns[2].state.artifacts = 1;
  match.towns[2].state.soldiers = 500;
  match.towns[3].state.armies.push({ to: 0, soldiers: 5, scouts: 0, intent: "conquer", sent: 1, arrive: 2, home: 3, loot: {}, artifacts: 3 });
  assert.deepEqual(standings(match).slice(0, 3).map(r => [r.seat, r.score]), [[3, 3], [1, 2], [2, 1]]);
  assert.equal(mapView(match)[3].score, 3, "everyone sees the points, artifacts on the way home included");
  match.towns[4].state.artifacts = 1;
  match.towns[4].state.scouts = 1;
  match.towns[5].state.artifacts = 1;
  assert.deepEqual(standings(match).slice(2, 5).map(r => r.seat), [2, 4, 5]);
});

// Two armies arriving at a lair together.
function race(mine, theirs) {
  const { match, site } = setup(20, 0);
  [mine, theirs].forEach((soldiers, seat) => match.towns[seat].state.armies = [{ to: site, soldiers, scouts: 0,
    intent: "conquer", sent: match.day, arrive: match.day + 1, home: match.day + 2, loot: null, artifacts: 0 }]);
  return resolveDay(match, []).reports[0].battles[0].sides.filter(s => s.role === "conquer");
}

test("only the stronger of two conquerors lives to take the artifact, and neither of two equals", () => {
  const sides = race(101, 100);
  assert.ok(sides[0].lost.soldiers < 101);
  assert.equal(sides[1].lost.soldiers, 100);
  assert.deepEqual(sides.map(s => s.artifacts), [1, 0]);
  const equal = race(100, 100);
  assert.deepEqual(equal.map(s => s.lost.soldiers), [100, 100]);
  assert.deepEqual(equal.map(s => s.artifacts), [0, 0]);
});
