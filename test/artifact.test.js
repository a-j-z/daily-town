import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { newState, resolveTown, checkUpgrade } from "../js/rules.js";
import { newMatch, resolveDay, standings } from "../js/match.js";
import { SITES, travelDays } from "../js/map.js";

// A match of people with nothing lying about, so each test places what it needs.
function quiet(seed = 1) {
  const match = newMatch(seed, Array(8).fill(null));
  for (const t of match.towns) Object.assign(t.state.resources, { wood: 100, stone: 100, grain: 200 });
  match.guarded = {};
  return match;
}
const nearSite = match => SITES.findIndex((_, s) => match.sites[s] && travelDays(match.towns[0].state.site, s) === 1);
const lair = (guards, full = guards) => ({ artifacts: 1, guards, full });
const send = (to, soldiers, intent = "conquer", scouts = 0) => [{ upgrades: [], train: 0, march: [{ to, soldiers, scouts, intent }] }];
// A lair one day from me, and soldiers to send there.
function setup(guards, soldiers, stock = 0) {
  const match = quiet(), site = nearSite(match);
  match.guarded[site] = lair(guards);
  match.sites[site] = { wood: stock, stone: stock, grain: stock };
  Object.assign(match.towns[0].state, { soldiers, scouts: 5 });
  return { match, site };
}

test("8 artifacts lie at 8 empty sites behind 10 to 30 guards", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const { guarded, sites } = newMatch(seed);
    const lairs = Object.entries(guarded);
    assert.equal(lairs.length, CONFIG.artifacts.count);
    for (const [site, { artifacts, guards, full }] of lairs) {
      assert.ok(sites[site], "not under a town");
      assert.equal(artifacts, 1);
      assert.equal(guards, full);
      assert.ok(full >= 10 && full <= 30);
    }
  }
});

test("a conquering army that beats the guards takes the artifact, at the cost of loot room", () => {
  const { match, site } = setup(10, 30, 200);
  const out = resolveDay(match, send(site, 30));
  const mine = out.reports[0].battles[0].sides.find(s => s.seat === 0);
  assert.equal(mine.artifacts, 1);
  assert.equal(mine.lost.soldiers, 7);    // 300 against 120: r = 0.4
  const load = Object.values(mine.took).reduce((a, b) => a + b, 0);
  assert.equal(load, 23 * 20 - 100);      // room for 360 after the artifact
  assert.equal(out.match.guarded[site], undefined);
  assert.equal(out.match.towns[0].state.artifacts, 0, "still on the way");
  const home = resolveDay(out.match, []);
  assert.equal(home.match.towns[0].state.artifacts, 1);
  assert.equal(home.reports[0].returned[0].artifacts, 1);
});

test("fewer than 5 survivors can't carry it, and the guards grow back 2 a day", () => {
  const { match, site } = setup(5, 8);
  const out = resolveDay(match, send(site, 8));   // 80 against 60: 2 survive
  const mine = out.reports[0].battles[0].sides.find(s => s.seat === 0);
  assert.equal(mine.artifacts, 0);
  assert.deepEqual(out.match.guarded[site], { artifacts: 1, guards: 2, full: 5 });
  assert.deepEqual(out.match.towns[0].seen[site].relics, { day: 2, artifacts: 1, guards: 0 });
  assert.equal(resolveDay(resolveDay(out.match, []).match, []).match.guarded[site].guards, 5);
});

test("a looting army takes no artifact, and wears the guards down", () => {
  const { match, site } = setup(10, 40);
  const out = resolveDay(match, send(site, 40, "loot"));
  assert.equal(out.reports[0].battles[0].sides.find(s => s.seat === 0).artifacts, 0);
  assert.equal(out.match.guarded[site].artifacts, 1);
  assert.ok(out.match.guarded[site].guards < 10);
});

test("a lone scout slips past the guards and sees them", () => {
  const { match, site } = setup(12, 0);
  const out = resolveDay(match, send(site, 0, "loot", 1));
  assert.equal(out.reports[0].battles.length, 0);
  const [report] = out.reports[0].scouted;
  assert.equal(report.artifacts, 1);
  assert.equal(report.guards, 12);
  assert.equal(out.match.towns[0].state.armies[0].scouts, 1);
  assert.deepEqual(out.match.towns[0].seen[site].relics, { day: 2, artifacts: 1, guards: 12 });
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

test("a town's artifacts take 5 surviving scouts to see", () => {
  const { match, site } = holder(2, 0);
  assert.equal(resolveDay(match, send(site, 0, "loot", 4)).reports[0].scouted[0].artifacts, undefined);
  assert.equal(resolveDay(match, send(site, 0, "loot", 5)).reports[0].scouted[0].artifacts, 2);
});

test("stages 2 and 3 can only be ordered with artifacts at home, which aren't used up", () => {
  const state = newState();
  Object.assign(state.levels, { featSite: 1, storage: 4, townCenter: 3 });
  state.resources = { wood: 900, stone: 900, grain: 900 };
  const order = { upgrades: ["featSite"], train: 0 };
  assert.match(checkUpgrade(state, { upgrades: [], train: 0 }, "featSite").reason, /1 more artifact/);
  assert.equal(resolveTown(state, order).state.levels.featSite, 1);
  state.artifacts = 1;
  const built = resolveTown(state, order).state;
  assert.equal(built.levels.featSite, 2);
  assert.equal(built.artifacts, 1);
});

test("artifacts rank after Feat stages and army, counting those on the way home", () => {
  const match = quiet();
  match.towns[1].state.soldiers = 500;
  match.towns[2].state.artifacts = 1;
  match.towns[3].state.armies.push({ to: 0, soldiers: 5, scouts: 0, intent: "conquer", sent: 1, arrive: 2, home: 3, loot: {}, artifacts: 2 });
  assert.deepEqual(standings(match).slice(0, 3).map(r => r.seat), [1, 3, 2]);
  match.towns[1].state.soldiers = 0;
  match.towns[2].state.soldiers = 5;   // level with seat 3's army, so artifacts decide
  assert.deepEqual(standings(match).slice(0, 2).map(r => r.seat), [3, 2]);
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
