import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { askRange, checkOffer, checkAccept, resolveTown, newState, available } from "../js/rules.js";
import { newMatch, resolveDay, market, myOffers, botView } from "../js/match.js";
import { travelDays } from "../js/map.js";

const none = { upgrades: [], train: 0 };
const offer = (give, amount, want, ask) => ({ give, amount, want, ask });

// A match with no bot moves and plenty in every town, so only trade changes anything.
function quiet(stock = 250, seed = 1) {
  const match = newMatch(seed);
  for (const t of match.towns) {
    Object.assign(t.state.resources, { wood: stock, stone: stock, grain: stock });
    t.state.levels.storage = 4;
  }
  return match;
}
// Orders for one day by seat: {seat: orders}.
const day = (match, bySeat = {}) => resolveDay(match, match.towns.map((_, seat) => ({ ...none, ...bySeat[seat] })));
const away = (match, a, b) => travelDays(match.towns[a].state.site, match.towns[b].state.site);
// Takes the offer of `from` that is on the market.
const take = (match, seat) => ({ accept: [market(match, seat)[0]] });
const posted = (give = "wood", amount = 100, want = "stone", ask = 150) => {
  const before = quiet();
  return day(before, { 0: { offer: offer(give, amount, want, ask) } });
};
const has = (match, seat, res) => match.towns[seat].state.resources[res];

test("an offer asks between half and double, and gives at most 200", () => {
  const state = newState();
  state.resources = { wood: 500, stone: 500, grain: 500 };
  assert.deepEqual(askRange(100), [50, 200]);
  assert.equal(checkOffer(state, none, offer("wood", 200, "stone", 400)), null);
  assert.equal(checkOffer(state, none, offer("wood", 100, "stone", 50)), null);
  for (const bad of [offer("wood", 201, "stone", 200), offer("wood", 100, "stone", 49), offer("wood", 100, "stone", 201),
    offer("wood", 100, "wood", 100), offer("wood", 0, "stone", 0), offer("gold", 100, "stone", 100)])
    assert.ok(checkOffer(state, none, bad), JSON.stringify(bad));
});

test("goods on offer can't be spent but stay in storage", () => {
  const out = posted();
  const state = out.match.towns[0].state;
  assert.equal(out.reports[0].resources[0].spent, 0);
  assert.equal(out.reports[0].resources[0].held, 100);
  assert.deepEqual(state.holds, [{ res: "wood", amount: 100, until: 1 + CONFIG.trade.days }]);
  assert.equal(available(state, none).wood, state.resources.wood - 100);
  assert.ok(state.resources.wood >= 250, "nothing has left");
  assert.ok(checkOffer(newState(), none, offer("wood", 101, "stone", 101)), "can't offer what isn't there");
});

test("the offer appears the next day without saying whose it is", () => {
  const before = quiet();
  assert.deepEqual(market(before, 1), []);
  const { match } = posted();
  assert.deepEqual(market(match, 1), [{ id: 1, give: "wood", amount: 100, want: "stone", ask: 150, days: away(match, 0, 1) }]);
  assert.deepEqual(market(match, 0), [], "my own offer isn't one I can take");
  assert.deepEqual(botView(match, 1).market, market(match, 1));
  assert.equal(myOffers(match, 0)[0].left, CONFIG.trade.days);
});

test("each side's goods take the travel time", () => {
  let { match } = posted();
  const days = away(match, 0, 1);
  const stone = has(match, 1, "stone"), wood = has(match, 1, "wood"), mine = has(match, 0, "stone");
  const made = seat => resolveTown(match.towns[seat].state, none).report.resources.map(r => r.made);
  const [madeWood, madeStone] = made(1), [, myStone] = made(0);
  let out = day(match, { 1: take(match, 1) });
  assert.equal(out.match.offers.length, 0);
  assert.equal(out.reports[0].trade.events[0].kind, "sold");
  for (let i = 1; i < days; i++) out = day(out.match);
  assert.equal(out.match.day, match.day + days);
  assert.equal(has(out.match, 1, "wood"), wood + 100 + days * madeWood);
  assert.equal(has(out.match, 1, "stone"), stone - 150 + days * madeStone);
  assert.equal(has(out.match, 0, "stone"), mine + 150 + days * myStone);
  assert.ok(out.match.towns.every(t => !t.state.shipments.length));
});

test("the closer town gets an offer two of them take, and the other pays nothing", () => {
  let checked = 0, drawn = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const { match } = day(quiet(250, seed), { 0: { offer: offer("wood", 100, "stone", 100) } });
    const out = day(match, { 1: take(match, 1), 2: take(match, 2) });
    const lost = [1, 2].filter(seat => out.reports[seat].trade.events.some(e => e.kind === "missed"));
    assert.equal(lost.length, 1);
    const [loser] = lost, winner = 3 - loser;
    assert.ok(away(match, 0, winner) <= away(match, 0, loser));
    if (away(match, 0, 1) === away(match, 0, 2)) drawn.add(winner);
    else checked++;
    assert.deepEqual(out.match.towns[loser].state.resources, day(match).match.towns[loser].state.resources);
    assert.equal(out.match.towns[loser].state.shipments.length, 0);
    assert.deepEqual(day(match, { 1: take(match, 1), 2: take(match, 2) }), out, "the draw repeats");
  }
  assert.ok(checked > 0);
  assert.equal(drawn.size, 2, "a draw can go either way");
});

test("an offer nobody takes lets go of its goods after three days", () => {
  let { match } = posted("wood", 100, "stone", 200);
  for (let left = CONFIG.trade.days; left > 1; left--) {
    assert.equal(myOffers(match, 0)[0].left, left);
    const out = day(match);
    assert.deepEqual(out.reports[0].trade.events, []);
    assert.equal(out.match.towns[0].state.holds.length, 1);
    match = out.match;
  }
  assert.equal(myOffers(match, 0)[0].left, 1);
  const out = day(match);
  assert.equal(out.match.offers.length, 0);
  assert.equal(out.reports[0].trade.events[0].kind, "expired");
  assert.deepEqual(out.match.towns[0].state.holds, []);
});

// A town one day from mine, which holds `wood` and has 100 wood on offer for 100 stone.
function raidable(wood) {
  let match, raider = -1;
  for (let seed = 1; raider < 0; seed++) {
    match = quiet(250, seed);
    raider = match.towns.findIndex((t, i) => i && away(match, 0, i) === 1);
  }
  match = day(match, { 0: { offer: offer("wood", 100, "stone", 100) } }).match;
  Object.assign(match.towns[0].state.resources, { wood, stone: 0, grain: 0 });
  Object.assign(match.towns[raider].state, { soldiers: 200 });
  match.towns[raider].state.levels.storage = 6;
  return { match, raider };
}
const raid = match => ({ march: [{ to: match.towns[0].state.site, soldiers: 200, intent: "loot" }] });

test("raiders can take goods on offer", () => {
  const { match, raider } = raidable(250);
  const out = day(match, { [raider]: raid(match) });
  assert.equal(out.reports[0].resources[0].taken, 250);
});

test("a trade shrinks to what the seller has left, and both are told", () => {
  const { match } = raidable(50);
  const buyer = 1;
  const wood = has(match, buyer, "wood"), stone = has(match, buyer, "stone");
  const made = resolveTown(match.towns[buyer].state, none).report.resources.map(r => r.made);
  match.towns[0].state.resources.wood = 50;
  let out = day(match, { [buyer]: take(match, buyer) });
  const sold = out.reports[0].trade.events[0], bought = out.reports[buyer].trade.events[0];
  assert.deepEqual([sold.kind, sold.goods, sold.price, sold.short], ["sold", 50, 50, "me"]);
  assert.deepEqual([bought.kind, bought.goods, bought.price, bought.short], ["bought", 50, 50, "them"]);
  assert.equal(out.match.offers.length, 0);
  for (let i = 1; i < away(match, 0, buyer); i++) out = day(out.match);
  const days = away(match, 0, buyer);
  assert.equal(has(out.match, buyer, "wood"), wood + 50 + days * made[0]);
  assert.equal(has(out.match, buyer, "stone"), stone - 50 + days * made[1]);
});

test("a trade shrinks to what the buyer can still pay", () => {
  const { match } = raidable(250);
  match.towns[1].state.resources.stone = 30;
  const out = day(match, { 1: { accept: [market(match, 1)[0]] } });
  // With 30 stone it can't order a 100 stone offer at all.
  assert.deepEqual(out.reports[1].trade.accept, []);
});

test("a raid the same night cancels a trade the seller can no longer fill", () => {
  const { match, raider } = raidable(250);
  const buyer = [1, 2, 3].find(seat => seat !== raider);
  const before = has(match, buyer, "stone");
  const out = day(match, { [raider]: raid(match), [buyer]: take(match, buyer) });
  assert.equal(out.reports[0].trade.events[0].kind, "off");
  assert.equal(out.reports[0].trade.events[0].mine, true);
  assert.equal(out.reports[buyer].trade.events[0].kind, "off");
  assert.equal(out.match.offers.length, 0);
  assert.equal(out.match.towns[buyer].state.shipments.length, 0);
  assert.ok(has(out.match, buyer, "stone") >= before, "nothing was paid");
});

test("an order can't change the terms of an offer, or take its own", () => {
  const { match } = posted();
  const cheat = { ...market(match, 1)[0], amount: 200, ask: 1, days: 0 };
  const out = day(match, { 1: { accept: [cheat, cheat] }, 0: { accept: [{ ...cheat, id: 1 }] } });
  assert.deepEqual(out.reports[1].trade.accept, market(match, 1));
  assert.deepEqual(out.reports[0].trade.accept, []);
});

test("an offer can't be taken without the price, or if it would arrive too late", () => {
  const state = { ...newState(), day: CONFIG.days };
  state.resources = { wood: 500, stone: 500, grain: 500 };
  const wanted = { id: 1, ...offer("wood", 100, "stone", 100), days: 1 };
  assert.equal(checkAccept(state, none, wanted), null);
  assert.ok(checkAccept(state, none, { ...wanted, days: 2 }));
  assert.ok(checkAccept(state, none, { ...wanted, ask: 501 }));
  assert.ok(checkAccept(state, { ...none, accept: [wanted] }, wanted));
  assert.ok(checkOffer(state, none, offer("wood", 100, "stone", 100)), "nobody could take it");
});

test("the last day closes every offer still open", () => {
  const match = { ...posted().match, day: CONFIG.days };
  for (const t of match.towns) t.state.day = CONFIG.days;
  const out = day(match);
  assert.equal(out.match.offers.length, 0);
  assert.deepEqual(out.match.towns[0].state.holds, []);
});

test("raiders can't take goods that arrive the night they attack", () => {
  let match, seat = -1;
  for (let seed = 1; seat < 0; seed++) {
    match = quiet(0, seed);
    seat = match.towns.findIndex((t, i) => i && away(match, 0, i) === 1);
  }
  match.towns[0].state.shipments = [{ res: "wood", amount: 100, sent: 1, arrive: 2 }];
  match.towns[seat].state.soldiers = 30;
  const out = day(match, { [seat]: { march: [{ to: match.towns[0].state.site, soldiers: 30, intent: "loot" }] } });
  const wood = out.reports[0].resources[0];
  assert.equal(wood.taken, 0);
  assert.equal(wood.goods, 100);
  assert.equal(wood.after, 100 + wood.made);
});
