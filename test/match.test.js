import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { resolveTown, queued } from "../js/rules.js";
import { newMatch, playDay, resolveDay, standings, botView } from "../js/match.js";
import { botOrders } from "../js/bots.js";


const bots = [...CONFIG.bots, CONFIG.extraBot];
const none = { upgrades: [], train: 0 };
const playOut = match => {
  while (!match.over) match = playDay(match, none).match;
  return match;
};

test("a match seats me and 7 bots under different aliases", () => {
  const { towns } = newMatch(1);
  assert.equal(towns.length, 8);
  assert.equal(towns[0].strategy, null);
  assert.ok(towns.slice(1).every(t => t.strategy));
  assert.equal(new Set(towns.map(t => t.alias)).size, 8);
});

test("the same seed and orders give the same match", () => {
  assert.deepEqual(playOut(newMatch(7, bots)), playOut(newMatch(7, bots)));
  assert.notDeepEqual(playOut(newMatch(7, bots)), playOut(newMatch(8, bots)));
});

test("my town resolves as it would alone, which is what the preview shows", () => {
  let match = newMatch(3);
  const orders = { upgrades: ["farm1"], train: 1 };
  const alone = resolveTown(match.towns[0].state, orders);
  const together = playDay(match, orders);
  assert.deepEqual(together.match.towns[0].state, alone.state);
  assert.deepEqual(together.reports[0], { ...alone.report, news: [], battles: [], scouted: [], incoming: [] });
  assert.equal(match.day, 1, "the old match is left alone");
});

test("day 30 ends the match with standings", () => {
  let match = newMatch(2), last;
  for (let day = 1; day <= CONFIG.days; day++) {
    assert.equal(match.over, false);
    last = playDay(match, none);
    match = last.match;
  }
  assert.equal(match.over, true);
  assert.equal(last.standings.length, 8);
  assert.equal(last.standings.at(-1).seat, 0, "doing nothing comes last");
  assert.equal(resolveDay(match, []).reports, null);
});

test("standings use each tie-break in turn and share full ties", () => {
  const match = newMatch(4);
  const set = (seat, levels, soldiers = 0) => {
    Object.assign(match.towns[seat].state.levels, levels);
    match.towns[seat].state.soldiers = soldiers;
  };
  set(1, { featSite: 1 });
  set(2, {}, 1);
  set(3, { farm1: 2 });
  match.towns[4].state.resources.wood += 1;
  const rows = standings(match);
  assert.deepEqual(rows.slice(0, 4).map(r => r.seat), [1, 2, 3, 4]);
  assert.deepEqual(rows.map(r => r.place), [1, 2, 3, 4, 5, 5, 5, 5]);
});

test("every bot order is one the rules accept", () => {
  for (let seed = 1; seed <= 20; seed++) {
    let match = newMatch(seed, bots);
    while (!match.over) {
      match.towns.forEach((town, seat) => {
        const orders = botOrders(town.strategy, botView(match, seat), town.traits);
        const { state, report } = resolveTown(town.state, orders);
        for (const id of orders.upgrades) assert.equal(state.levels[id], town.state.levels[id] + queued(orders, id));
        assert.equal(report.army.soldiers.trained, orders.train);
        assert.equal(report.army.scouts.trained, orders.trainScouts);
        for (const kind of ["soldiers", "scouts"])
          assert.equal(report.army[kind].sent, (orders.march || []).reduce((sum, m) => sum + m[kind], 0));
      });
      match = playDay(match, none).match;
    }
  }
});

test("a full bot match takes under a second", () => {
  const start = performance.now();
  playOut(newMatch(1, bots));
  assert.ok(performance.now() - start < 1000);
});

test("the builder bot goes past three stages and never marches", () => {
  let past = 0;
  for (let seed = 1; seed <= 10; seed++) {
    let match = newMatch(seed, bots);
    const seat = bots.indexOf("builder");
    while (!match.over) {
      const day = playDay(match, none);
      assert.equal(day.orders[seat].march.length, 0);
      match = day.match;
    }
    past += match.towns[seat].state.levels.featSite > 3;
  }
  assert.ok(past > 0);
});
