// Battle points and the game points they make.
import test from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { newState, battleCost, battlePoints, score } from "../js/rules.js";
import { fight, credit } from "../js/combat.js";
import { newMatch, playDay, mapView, standings } from "../js/match.js";

const side = (role, soldiers, scouts = 0) => ({ role, soldiers, scouts });
const all = () => true;

test("each game point from battle costs more than the last", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(battleCost), [300, 700, 1200, 1800, 2500]);
  assert.deepEqual([0, 299, 300, 699, 700, 1799, 1800].map(battlePoints), [0, 0, 1, 1, 2, 3, 4]);
});

test("game points are Feat stages, artifacts and battle together", () => {
  const state = { ...newState(), artifacts: 1, battle: 700 };
  state.levels.featSite = 2;
  assert.equal(score(state), 2 + 1 + 2);
});

test("ties on points go to the most battle points, ahead of defensive strength", () => {
  const match = newMatch(4);
  match.towns[1].state.soldiers = 500;
  match.towns[2].state.battle = 40;
  match.towns[3].state.battle = 90;
  const rows = standings(match);
  assert.deepEqual(rows.slice(0, 3).map(r => [r.seat, r.score, r.battle]), [[3, 0, 90], [2, 0, 40], [1, 0, 0]]);
  assert.deepEqual(rows.slice(0, 3).map(r => r.place), [1, 2, 3]);
});

test("each side earns the strength of the units it killed", () => {
  const fought = fight([side("defend", 30), side("conquer", 60)]);
  const [home, away] = fought;
  const { attack, defense } = CONFIG.units.soldiers;
  assert.deepEqual(credit(fought, all),
    [(away.soldiers - away.left.soldiers) * attack, (home.soldiers - home.left.soldiers) * defense]);
});

test("in a fight of three the dead are shared out by strength", () => {
  const fought = fight([side("defend", 20), side("loot", 30), side("loot", 10)]);
  const [big, small] = [1, 2];
  const won = credit(fought, s => s === fought[0]);   // count only the defender's dead
  const worth = (20 - fought[0].left.soldiers) * CONFIG.units.soldiers.defense;
  assert.equal(won[0], 0);
  assert.ok(won[big] > won[small]);
  assert.ok(Math.abs(won[big] + won[small] - worth) <= 1);
});

test("a match adds up battle points, and others see them in the total", () => {
  const match = newMatch(3);
  match.day = 9;
  for (const town of match.towns) { town.state.day = 9; town.state.resources.grain = 300; town.state.levels.storage = 4; town.state.levels.farm1 = 4; }
  match.towns[0].state.soldiers = 60;
  match.towns[1].state.soldiers = 30;
  let day = playDay(match, { upgrades: [], train: 0, trainScouts: 0, offer: null, accept: [],
    march: [{ to: match.towns[1].state.site, soldiers: 60, scouts: 0, intent: "conquer" }] });
  let battle;
  for (let i = 0; i < 4 && !battle; i++) {
    battle = day.reports[0].battles.find(b => b.town === 1);
    if (!battle) day = playDay(day.match);
  }
  const mine = battle.sides.find(s => s.seat === 0);
  assert.ok(mine.earned > 0);
  assert.ok(day.match.towns[0].state.battle >= mine.earned);
  assert.ok(day.match.towns[1].state.battle > 0, "the defender earns too");
  assert.equal(mapView(day.match)[0].score, score(day.match.towns[0].state));
});

test("bots only attack towns they have scouted", () => {
  const lineup = [CONFIG.extraBot, ...CONFIG.bots];
  let fought = 0;
  for (let seed = 1; seed <= 5; seed++) {
    let match = newMatch(seed, lineup);
    while (!match.over) {
      const day = playDay(match);
      day.orders.forEach((orders, seat) => orders.march.forEach(m => {
        const town = match.towns.findIndex(t => t.state.site === m.to);
        if (town < 0 || !m.soldiers || m.scouts) return;
        const { scout, visit } = match.towns[seat].seen[m.to] || {};
        const seen = [scout, visit].some(x => x?.soldiers != null);
        assert.ok(seen || match.towns[seat].seen[m.to]?.relics, `seat ${seat}, seed ${seed}`);
        fought++;
      }));
      match = day.match;
    }
  }
  assert.ok(fought > 0);
});

test("guards are worth nothing", () => {
  assert.equal(CONFIG.battle.guards, false);
  const match = newMatch(3);
  const towns = new Set(match.towns.map(t => t.state.site));
  const post = match.guards.findIndex((g, site) => g && !towns.has(site));
  match.towns[0].state.soldiers = 80;
  match.towns[0].state.resources.grain = 500;
  match.towns[0].state.levels.storage = 4;
  let day = playDay(match, { upgrades: [], train: 0, trainScouts: 0, offer: null, accept: [],
    march: [{ to: post, soldiers: 80, scouts: 0, intent: "conquer" }] });
  for (let i = 0; i < 4 && !day.reports[0].battles.length; i++) day = playDay(day.match);
  const battle = day.reports[0].battles[0];
  assert.equal(battle.sides.find(s => s.seat === 0).earned, 0);
});
