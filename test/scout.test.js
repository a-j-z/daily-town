// Scouts: who notices whom, what survivors see, and what stays hidden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fight } from "../js/combat.js";
import { resolveTown, checkTrain, newState, armySize } from "../js/rules.js";
import { newMatch, resolveDay, incoming } from "../js/match.js";
import { SITES, travelDays } from "../js/map.js";

// A match of people, so nothing happens except what the test orders.
function quiet(seed) {
  const match = newMatch(seed, Array(8).fill(null));
  for (const t of match.towns) Object.assign(t.state.resources, { wood: 100, stone: 100, grain: 200 });
  match.guards = match.sites.map(s => s && { artifacts: 0, guards: 0, full: 0 });
  return match;
}
// Me and a town a given number of days away.
function neighbour(days = 1) {
  for (let seed = 1; ; seed++) {
    const match = quiet(seed);
    const seat = match.towns.findIndex((t, i) => i && travelDays(match.towns[0].state.site, t.state.site) === days);
    if (seat > 0) return { match, seat, me: match.towns[0].state, them: match.towns[seat].state, site: match.towns[seat].state.site };
  }
}
const send = (to, soldiers, scouts, intent = "loot") => ({ upgrades: [], train: 0, march: [{ to, soldiers, scouts, intent }] });

test("scouts cost 15 wood and 5 grain, less with a better barracks, and eat 1 grain", () => {
  assert.deepEqual(checkTrain(newState(), { upgrades: [], train: 0 }, 1, "scouts").cost, { wood: 15, grain: 5 });
  const state = newState();
  state.levels.barracks = 3;
  assert.deepEqual(checkTrain(state, { upgrades: [], train: 0 }, 1, "scouts").cost, { wood: 12, grain: 4 });
  const { state: next, report } = resolveTown(newState(), { upgrades: [], train: 0, trainScouts: 2 });
  assert.equal(next.scouts, 2);
  assert.equal(report.army.eaten, 2);
  assert.equal(armySize(next), 0, "scouts don't count as army");
});

test("scouts add 2 to a side's strength", () => {
  const [a, b] = fight([{ role: "defend", soldiers: 1, scouts: 3 }, { role: "loot", soldiers: 2, scouts: 5 }]);
  assert.equal(a.strength, 12 + 6);
  assert.equal(b.strength, 20 + 10);
});

test("scouts that outnumber the town's go unnoticed and report back", () => {
  const { match, seat, me, them, site } = neighbour();
  me.scouts = 3;
  Object.assign(them, { soldiers: 7, scouts: 2 });
  const out = resolveDay(match, [send(site, 0, 3)]);
  assert.deepEqual(out.reports[seat].battles, []);
  assert.deepEqual(out.reports[0].battles, []);
  const [found] = out.reports[0].scouted;
  assert.equal(found.soldiers, 7);
  assert.equal(found.scouts, 2);
  assert.ok(found.levels && found.resources, "3 scouts see buildings and resources");
  assert.equal(found.levels.featSite, undefined, "Feat stages would give away how many artifacts they hold");
  assert.equal(out.match.towns[0].seen[site].scout.day, 2);
  const home = resolveDay(out.match, []);
  assert.equal(home.match.towns[0].state.scouts, 3);
});

test("one scout sees only who is at home", () => {
  const { match, me, them, site } = neighbour();
  me.scouts = 1;
  them.soldiers = 4;
  const [found] = resolveDay(match, [send(site, 0, 1)]).reports[0].scouted;
  assert.equal(found.soldiers, 4);
  assert.equal(found.levels, undefined);
  assert.equal(found.resources, undefined);
});

test("as many scouts at home is enough to catch them, and the whole garrison fights", () => {
  const { match, seat, me, them, site } = neighbour();
  me.scouts = 3;
  Object.assign(them, { soldiers: 10, scouts: 3 });
  const out = resolveDay(match, [send(site, 0, 3)]);
  const [battle] = out.reports[seat].battles;
  assert.equal(battle.sides[0].strength, 10 * 12 + 3 * 2);
  assert.equal(battle.sides[1].scouts, 3);
  assert.deepEqual(out.reports[0].scouted, [], "none lived to report");
});

test("the town isn't told about scouts it didn't spot among soldiers", () => {
  const { match, seat, me, them, site } = neighbour();
  Object.assign(me, { soldiers: 20, scouts: 4 });
  them.scouts = 1;
  const out = resolveDay(match, [send(site, 20, 4)]);
  const theirs = out.reports[seat].battles[0].sides.find(s => s.seat === 0);
  assert.equal(theirs.scouts, 0);
  assert.equal(theirs.strength, 200);
  const mine = out.reports[0].battles[0].sides.find(s => s.seat === 0);
  assert.equal(mine.scouts, 4);
  assert.equal(mine.strength, 208);
});

test("scouts sent alone aren't seen on the way, soldiers are", () => {
  const { match, seat, me, site } = neighbour(2);
  Object.assign(me, { soldiers: 5, scouts: 3 });
  assert.deepEqual(incoming(resolveDay(match, [send(site, 0, 3)]).match, seat), []);
  assert.equal(incoming(resolveDay(match, [send(site, 5, 3)]).match, seat).length, 1);
});

test("scouts alone at a site are noticed by nobody there", () => {
  const match = quiet(1);
  const me = match.towns[0].state;
  me.scouts = 3;
  const site = SITES.findIndex((_, s) => match.sites[s] && travelDays(me.site, s) === 1);
  match.sites[site] = { wood: 50, stone: 60, grain: 70 };
  const out = resolveDay(match, [send(site, 0, 3)]);
  assert.deepEqual(out.reports[0].battles, []);
  assert.deepEqual(out.reports[0].scouted[0].resources, { wood: 50, stone: 60, grain: 70 });
});

test("when grain runs out, soldiers at home leave before scouts", () => {
  const state = { ...newState(), soldiers: 2, scouts: 4, resources: { wood: 0, stone: 0, grain: 0 } };
  state.levels = { ...state.levels, farm1: 0, farm2: 0 };
  state.resources.grain = 7 + 4;   // 7 people, then enough for the four scouts
  const out = resolveTown(state, { upgrades: [], train: 0 });
  assert.equal(out.state.soldiers, 0);
  assert.equal(out.state.scouts, 4);
});
