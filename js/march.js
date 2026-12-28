// Sending soldiers out, and the cards that tell what marching armies did.
import { CONFIG } from "./config.js";
import { freeToSend, trip } from "./rules.js";
import { $, match, state, orders, placeName } from "./shared.js";
import { card, table, amounts } from "./cards.js";
import { render } from "./town.js";

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const soldiers = n => count(n, "soldier");
const days = n => count(n, "day");
const INTENTS = {
  loot: ["Loot", "Grab resources and pull back. Some get home even from a stronger side."],
  conquer: ["Conquer", "Fight to the last. Unless you are stronger, all of them are lost."]
};

export const planned = to => orders.march.find(m => m.to === to);
export function unsend(to) { orders.march = orders.march.filter(m => m.to !== to); }

// ---------- The send panel ----------
let draft = null, existing = false, done = () => {};

// What is known about a place before the army gets there.
function known(site) {
  const seen = match.towns[0].seen[site];
  const town = match.towns.some(t => t.state.site === site);
  if (!seen) return town ? "You don't know how many soldiers they have." : "Unexplored: you don't know what is there.";
  if (!town) return `You were here on day ${seen.day} and took ${seen.took} resources. It gathers ${CONFIG.siteResources.perDay} of each a day.`;
  return `On day ${seen.day} they had ${soldiers(seen.soldiers ?? 0)} left, and you took ${seen.took} resources.`;
}

function draw() {
  const { to, soldiers: n, intent } = draft;
  const max = freeToSend(state, orders, to);
  const { days: each, arrive, home } = trip(state, to);
  const late = arrive > CONFIG.days + 1;   // the last day's fighting still happens
  const step = (add, off) => `<button type="button" class="act ${add < 0 ? "less" : ""}" data-add="${add}"
    aria-label="${add < 0 ? "Remove" : "Add"} ${soldiers(Math.abs(add))}" ${off ? "disabled" : ""}>${add < 0 ? "−" : "+"}${Math.abs(add)}</button>`;
  const warn = late ? "The game ends before they would get there."
    : !max ? "No soldiers are free. Train some at the barracks; they can march from the next day."
    : home > CONFIG.days + 1 ? "They won't be home before the game ends, so their loot won't count." : "";
  $("sendTitle").textContent = `Send to ${placeName(to)}`;
  const staying = state.soldiers - orders.march.filter(m => m.to !== to).reduce((a, m) => a + m.soldiers, 0) - n;
  const unseen = each > 1 && match.towns.some(t => t.state.site === to);
  $("sendBody").innerHTML = `<p class="when">${days(each)} each way<br>Arrive day ${arrive}, home day ${home}</p>`
    + (warn ? `<p class="warn">${warn}</p>` : "")
    + card("troops", `<i class=i-soldier></i>Sending: ${n}`,
      `<div class="actRow stepper">${step(-5, !n)}${step(-1, !n)}${step(1, n >= max)}${step(5, n >= max)}</div>
      <div class="actRow"><button type="button" class="act less all" data-add="all" ${n >= max ? "disabled" : ""}>Send all ${max}</button></div>`
      + table([], [["Attack strength", n * CONFIG.soldier.attack], ["Can carry", n * CONFIG.soldier.carry], ["Left at home to defend", staying]]))
    + `<div class="actRow choice">${Object.entries(INTENTS).map(([id, [name]]) =>
      `<button type="button" data-intent="${id}" class="${id === intent ? "on" : ""}" aria-pressed="${id === intent}">${name}</button>`).join("")}</div>
    <p>${INTENTS[intent][1]}</p>
    <p>${known(to)}${unseen ? " They will see your army coming, but not how big it is." : ""}</p>`;
  $("sendGo").disabled = late || (!n && !existing);
  $("sendGo").textContent = !n && existing ? "Cancel this march" : n ? `Send ${soldiers(n)}` : "Choose how many";
}

export function openSend(to, after) {
  const old = planned(to);
  existing = !!old;
  draft = old ? { ...old } : { to, soldiers: 0, intent: "loot" };
  done = after;
  draw();
  $("sendBox").showModal();
  $("sendBody").scrollTop = 0;
}

$("sendBody").addEventListener("click", e => {
  const button = e.target.closest("button");
  if (!button) return;
  const { add, intent } = button.dataset, max = freeToSend(state, orders, draft.to);
  if (add) draft.soldiers = add === "all" ? max : Math.max(0, Math.min(max, draft.soldiers + +add));
  if (intent) draft.intent = intent;
  draw();
});
$("sendGo").addEventListener("click", () => {
  unsend(draft.to);
  if (draft.soldiers) orders.march.push(draft);
  $("sendBox").close();
  render();
  done();
});
$("sendClose").addEventListener("click", () => $("sendBox").close());

// ---------- Cards for the plan, the reports and the barracks ----------
// An army ordered or just sent. `cancel` adds the button that takes the order back.
export function marchCard(a, cancel) {
  const name = placeName(a.to);
  const when = a.arrive ? a : trip(state, a.to);
  return card("troops", `<i class=i-soldier></i>${cancel ? "March" : "Marched"} to ${name}`,
    table([], [["Soldiers", a.soldiers], ["Orders", INTENTS[a.intent][0]], ["Arrive", `Day ${when.arrive}`], ["Home again", `Day ${when.home}`]]),
    cancel ? `<button type="button" data-unsend="${a.to}" aria-label="Cancel the march to ${name}">✕</button>` : "");
}

export function homeCard(a, coming) {
  const loot = amounts(a.loot);
  return card("troops", `<i class=i-soldier></i>${coming ? "Coming home" : "Home"} from ${placeName(a.from)}`,
    `<p>${soldiers(a.soldiers)}, ${loot ? `bringing ${loot}` : "empty-handed"}.</p>`);
}

export const incomingCard = list => !list?.length ? "" : card("alarm", "⚠️ An army is on the way",
  list.map(a => `<p><strong>${match.towns[a.seat].alias}</strong> attacks your town on day ${a.arrive}.</p>`).join("")
  + `<p>You can't see how big it is or what it means to do.</p>`);

// Every army now out, for the barracks.
export function awayCard() {
  const rows = state.armies.map(a => [`${placeName(a.to)}<small>${a.loot ? "Coming home" : INTENTS[a.intent][0]}</small>`,
    a.soldiers, a.loot ? "—" : `Day ${a.arrive}`, `Day ${a.home}`]);
  return rows.length ? card("troops", "Armies out", table(["Where", "Soldiers", "Arrive", "Home"], rows)) : "";
}

// Why my side lost what it did.
function why(battle, me, others) {
  const S = me.strength, E = others.reduce((sum, s) => sum + s.strength, 0);
  const conquest = battle.sides.some(s => s.role === "conquer");
  const share = Math.round(me.lost / me.soldiers * 100);
  if (me.role === "defend" && !me.soldiers) return "You had no soldiers at home, so nothing stood in the way.";
  if (!E) return "There was nobody to fight.";
  const odds = `Your strength was ${S}, theirs ${E}.`;
  if (me.role === "loot") return `${odds} A looting army pulls back instead of fighting to the end: at those odds it loses ${share}%.`;
  if (me.role === "defend" && !conquest) return `${odds} Against raiders a defender loses half as many as a looter would: here ${share}%.`;
  const reason = me.role === "defend" ? "They came to conquer, a fight to the last." : "A conquest is a fight to the last.";
  return S > E ? `${odds} ${reason} You were stronger, so you kept the difference and lost ${share}%.`
    : `${odds} ${reason} The side that isn't stronger is wiped out.`;
}

// `left` is how many of my soldiers had marched out before this battle at home.
export function battleCard(battle, left = 0) {
  const me = battle.sides.find(s => s.seat === 0);
  const others = battle.sides.filter(s => s !== me);
  const attackers = battle.sides.filter(s => s.role !== "defend");
  const name = s => s.seat === 0 ? "You" : match.towns[s.seat].alias;
  const place = placeName(battle.site);
  const defending = me.role === "defend";
  const title = defending
    ? (attackers.length > 1 ? "Your town was attacked" : `${name(attackers[0])} ${attackers[0].role === "loot" ? "raided" : "tried to conquer"} your town`)
    : battle.town !== null ? `Your ${me.role === "loot" ? "raid" : "attack"} on ${place}`
    : others.length ? `Fight at ${place}` : `You reached ${place}`;
  const role = { defend: "at home", loot: "looting", conquer: "conquering" };
  let spoils;
  if (defending) spoils = attackers.map(s => {
    const took = amounts(s.took);
    return took ? `${name(s)} took ${took}.` : s.soldiers === s.lost ? `None of ${name(s)}'s army survived.` : `${name(s)} took nothing.`;
  }).join(" ") + ` The first ${battle.safe} of each resource is protected.`;
  else {
    const took = amounts(me.took), left = me.soldiers - me.lost;
    const town = battle.town !== null;
    spoils = (town && !others.some(s => s.soldiers) ? "Nobody was home to defend it. " : "")
      + (!left ? "None of your army survived."
        : `${took ? `You took ${took}.` : "There was nothing you could take."}${town ? ` They protect the first ${battle.safe} of each resource.` : ""} ${soldiers(left)} will be home on day ${me.home}.`);
  }
  const fought = others.some(s => s.soldiers);
  return card(me.lost || (defending && attackers.some(s => Object.values(s.took).some(Boolean))) ? "alarm" : "troops",
    `⚔️ ${title}`,
    (fought || defending ? table(["Army", "Soldiers", "Lost", "Strength"],
      [me, ...others].map(s => [`${name(s)}<small>${role[s.role]}</small>`, s.soldiers, s.lost, s.strength]))
      + `<p class="note">A soldier's strength is ${CONFIG.soldier.defense} at home and ${CONFIG.soldier.attack} away.</p>` : "")
    + (fought || defending ? `<p><strong>Why:</strong> ${why(battle, me, others)}${defending && left ? ` The ${soldiers(left)} you sent out had already left.` : ""}</p>` : "")
    + `<p>${spoils}</p>`);
}
