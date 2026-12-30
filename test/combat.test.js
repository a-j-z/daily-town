// Marching, combat and looting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { fight, plunder } from "../js/combat.js";
import { armySize, resolveTown, available } from "../js/rules.js";
import { newMatch, resolveDay, playDay, incoming, standings, mapView, botView } from "../js/match.js";
import { SITES, travelDays } from "../js/map.js";

const side = (role, soldiers, scouts = 0) => ({ role, soldiers, scouts });
const left = sides => fight(sides).map(s => s.left.soldiers);
const none = { upgrades: [], train: 0 };
const march = (to, soldiers, intent = "loot") => ({ upgrades: [], train: 0, march: [{ to, soldiers, intent }] });

test("the stronger side loses r^(2 − r) of its units, and the weaker side all of them", () => {
  // defender 10 × 12 = 120, attacker 30 × 10 = 300: r = 0.4
  assert.deepEqual(left([side("defend", 10), side("conquer", 30)]), [0, 23]);
  assert.deepEqual(left([side("defend", 30), side("conquer", 10)]), [27, 0]);   // r = 100 / 360
  assert.deepEqual(left([side("conquer", 10), side("conquer", 10)]), [0, 0]);
});

test("the further ahead an army is, the smaller its share of losses", () => {
  assert.deepEqual(left([side("conquer", 20), side("conquer", 10)]), [13, 0]);   // loses 7 of 20
  assert.deepEqual(left([side("conquer", 50), side("conquer", 10)]), [47, 0]);   // loses 3 of 50
});

test("looters lose E² / (S² + E²), and a defender facing only looters loses half its share", () => {
  // S = 100 against E = 120: the looter loses 144/244, the defender half of 100/244
  assert.deepEqual(left([side("defend", 10), side("loot", 10)]), [8, 4]);
  assert.deepEqual(left([side("defend", 0), side("loot", 10)]), [0, 10]);
  assert.deepEqual(left([side("loot", 10), side("loot", 10)]), [5, 5]);
});

test("each army splits its fire among its enemies by their size", () => {
  // the big conqueror is hit by 120 × 500/600 + 100 × 500/620, the others harder than their own strength
  assert.deepEqual(left([side("defend", 10), side("conquer", 50), side("conquer", 10)]), [0, 41, 0]);
  assert.deepEqual(left([side("conquer", 15), side("conquer", 10), side("conquer", 10)]), [4, 0, 0]);
  assert.deepEqual(left([side("conquer", 10), side("conquer", 10), side("conquer", 10)]), [0, 0, 0]);
});

test("of those fighting to the death, only the strongest survives, and none of two equals", () => {
  // the runner-up would have had a few left, as the third army drew some of the leader's fire
  assert.deepEqual(left([side("conquer", 101), side("conquer", 100), side("conquer", 50)]), [10, 0, 0]);
  assert.deepEqual(left([side("conquer", 100), side("conquer", 100), side("conquer", 50)]), [0, 0, 0]);
  // a looter isn't fighting to the death, so it can still get away
  assert.deepEqual(left([side("conquer", 40), side("conquer", 30), side("loot", 30)]).map(n => n > 0), [true, false, true]);
});

test("loot is split evenly between resources and shared by carry", () => {
  assert.deepEqual(plunder({ wood: 500, stone: 500, grain: 500 }, [300]), [{ wood: 100, stone: 100, grain: 100 }]);
  assert.deepEqual(plunder({ wood: 500, stone: 10, grain: -40 }, [300]), [{ wood: 290, stone: 10, grain: 0 }]);
  assert.deepEqual(plunder({ wood: 60, stone: 60, grain: 60 }, [200, 100]),
    [{ wood: 40, stone: 40, grain: 40 }, { wood: 20, stone: 20, grain: 20 }]);
  assert.deepEqual(plunder({ wood: 60, stone: 60, grain: 60 }, [0]), [{ wood: 0, stone: 0, grain: 0 }]);
});

// A match of people, so nothing happens except what the test orders.
function quiet(seed = 1) {
  const match = newMatch(seed, Array(8).fill(null));
  for (const t of match.towns) Object.assign(t.state.resources, { wood: 100, stone: 100, grain: 200 });
  match.guards = match.sites.map(s => s && { artifacts: 0, guards: 0, full: 0 });
  return match;
}
const run = (match, ...days) => days.reduce((m, orders) => resolveDay(m, orders).match, match);
// A town a given number of days from mine.
const neighbour = (match, days) => {
  for (let seed = 1; ; seed++) {
    const m = quiet(seed);
    const seat = m.towns.findIndex((t, i) => i && travelDays(m.towns[0].state.site, t.state.site) === days);
    if (seat > 0) return { match: m, seat, site: m.towns[seat].state.site };
  }
};
const emptySite = (match, days) => SITES.findIndex((_, s) => match.sites[s] && travelDays(match.towns[0].state.site, s) === days);

test("a 1-day raid sent on day 3 attacks on day 4 and is home on day 5", () => {
  let { match, site } = neighbour(null, 1);
  match = run(match, [], []);
  match.towns[0].state.soldiers = 10;
  let out = resolveDay(match, [march(site, 6)]);
  assert.equal(out.match.day, 4);
  assert.equal(out.reports[0].battles.length, 1);
  assert.equal(out.match.towns[0].state.soldiers, 4);
  assert.equal(out.match.towns[0].state.armies[0].soldiers, 6);
  out = resolveDay(out.match, []);
  assert.equal(out.match.day, 5);
  assert.equal(out.match.towns[0].state.soldiers, 10);
  assert.deepEqual(out.match.towns[0].state.armies, []);
  assert.equal(out.reports[0].returned[0].soldiers, 6);
});

test("a 2-day raid sent on day 3 is seen on day 4, lands on day 5 and is home on day 7", () => {
  let { match, seat, site } = neighbour(null, 2);
  match = run(match, [], []);
  match.towns[0].state.soldiers = 8;
  let out = resolveDay(match, [march(site, 8)]);
  assert.deepEqual(out.reports[seat].incoming, [{ seat: 0, arrive: 5 }], "who and when, nothing else");
  assert.equal(out.reports[seat].battles.length, 0);
  out = resolveDay(out.match, []);
  assert.equal(out.reports[seat].battles.length, 1);
  assert.deepEqual(incoming(out.match, seat), []);
  match = run(out.match, []);
  assert.equal(match.day, 6);
  assert.equal(match.towns[0].state.soldiers, 0);
  match = run(match, []);
  assert.equal(match.day, 7);
  assert.equal(match.towns[0].state.soldiers, 8);
});

test("a 1-day attack is never seen coming", () => {
  const { match, seat, site } = neighbour(null, 1);
  match.towns[0].state.soldiers = 5;
  const out = resolveDay(match, [march(site, 5)]);
  assert.deepEqual(out.reports[seat].incoming, []);
  assert.equal(out.reports[seat].battles.length, 1);
});

test("raiders take whatever is left unspent, with nothing protected", () => {
  const { match, seat, site } = neighbour(null, 1);
  match.towns[0].state.soldiers = 50;
  Object.assign(match.towns[seat].state.resources, { wood: 280, stone: 90, grain: 150 });
  const spend = { upgrades: ["farm1"], train: 0 };   // 70 wood and 70 stone
  const orders = [march(site, 50)];
  orders[seat] = spend;
  const out = resolveDay(match, orders);
  const took = out.reports[0].battles[0].sides.find(s => s.seat === 0).took;
  assert.deepEqual(took, { wood: 210, stone: 20, grain: 150 });
  assert.deepEqual(out.reports[seat].resources.map(r => r.taken), [210, 20, 150]);
});

test("each report's sums add up, for soldiers and resources", () => {
  for (let seed = 1; seed <= 20; seed++) {
    let match = newMatch(seed, [...CONFIG.bots, CONFIG.extraBot]);
    while (!match.over) {
      const day = playDay(match);
      for (const report of day.reports) {
        for (const r of report.resources) assert.equal(r.after,
          r.before - r.spent - r.taken - r.sent + r.brought + r.goods + r.made - r.lost - (r.popAte || 0) - (r.eaten || 0), `${r.res} ${seed}`);
        for (const a of [report.army.soldiers, report.army.scouts])
          assert.equal(a.after + a.away, a.before + a.awayBefore + a.trained - a.fell - a.fellAway - a.deserted);
      }
      for (const t of day.match.towns) {
        assert.ok(t.state.soldiers >= 0 && t.state.scouts >= 0 && Object.values(t.state.resources).every(n => n >= 0));
        assert.ok(t.state.armies.every(x => x.soldiers + x.scouts > 0));
      }
      match = day.match;
    }
  }
});

test("sites gather 20 a day up to 300, and start with 0 to 100", () => {
  const match = quiet();
  const stocks = match.sites.filter(Boolean);
  assert.equal(stocks.length, 88);
  assert.ok(stocks.every(s => Object.values(s).every(n => n >= 0 && n <= 100)));
  const site = match.sites.findIndex(Boolean);
  const later = run(match, ...Array(30).fill([]));
  assert.deepEqual(later.sites[site], { wood: 300, stone: 300, grain: 300 });
});

test("an army can loot an empty site", () => {
  const match = quiet();
  match.towns[0].state.soldiers = 30;
  const site = emptySite(match, 1);
  match.sites[site] = { wood: 80, stone: 80, grain: 80 };
  const out = resolveDay(match, [march(site, 30)]);
  assert.deepEqual(out.reports[0].battles[0].sides[0].took, { wood: 80, stone: 80, grain: 80 });
  assert.deepEqual(out.match.sites[site], { wood: 20, stone: 20, grain: 20 });
  const home = resolveDay(out.match, []);
  assert.deepEqual(home.reports[0].resources.map(r => r.brought), [80, 80, 80]);
});

test("only soldiers at home can be sent, not ones trained today", () => {
  const match = quiet();
  match.towns[0].state.soldiers = 3;
  const [a, b] = [emptySite(match, 1), emptySite(match, 2)];
  const { state } = resolveTown(match.towns[0].state,
    { upgrades: [], train: 2, march: [{ to: a, soldiers: 2, intent: "loot" }, { to: b, soldiers: 5, intent: "conquer" }] });
  assert.deepEqual(state.armies.map(x => x.soldiers), [2, 1]);
  assert.equal(state.soldiers, 2);
});

test("armies away eat from home, and those at home leave first when grain runs out", () => {
  const match = quiet();
  const state = match.towns[0].state;
  state.soldiers = 100;
  state.resources = { wood: 0, stone: 0, grain: 9 };
  const out = resolveTown(state, march(emptySite(match, 2), 50));
  assert.equal(out.report.army.deserted, 60);   // 89 grain, 9 to the people, 40 soldiers fed
  assert.equal(out.state.soldiers, 0);
  assert.equal(out.state.armies[0].soldiers, 40);
  assert.equal(armySize(out.state), 40);
});

test("armies still out count towards the standings", () => {
  const match = quiet();
  match.towns[0].state.soldiers = 10;
  const out = resolveDay(match, [march(emptySite(match, 3), 10)]);
  assert.equal(standings(out.match).find(r => r.seat === 0).army, 10);
});

test("a bot's view holds nothing hidden about other towns", () => {
  const view = botView(newMatch(1), 1);
  assert.deepEqual(Object.keys(view), ["seat", "town", "towns", "incoming", "market", "offers", "seen"]);
  assert.deepEqual(view.towns, mapView(newMatch(1)));
});

test("a new highest score is news to everyone, once", () => {
  const match = quiet();
  for (const t of match.towns) Object.assign(t.state.resources, { wood: 300, stone: 300, grain: 300 });
  const build = seats => seats.reduce((orders, seat) => { orders[seat] = { upgrades: ["featSite"], train: 0 }; return orders; }, []);
  const first = resolveDay(match, build([2, 5]));
  assert.deepEqual(first.reports[0].news, [{ score: 1, seats: [2, 5] }]);
  assert.deepEqual(first.reports[7].news, first.reports[0].news);
  const second = resolveDay(first.match, build([3]));
  assert.equal(second.match.towns[3].state.levels.featSite, 1);
  assert.deepEqual(second.reports[0].news, [], "reaching 1 point second is not news");
});
