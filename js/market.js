// The market: taking other towns' offers and making my own.
import { CONFIG } from "./config.js";
import { checkAccept, checkOffer, askRange, available } from "./rules.js";
import { market, myOffers } from "./match.js";
import { $, RESOURCES, match, state, orders, tut } from "./shared.js";
import { card, goods, count } from "./cards.js";
import { render, place } from "./town.js";
import { select, showResource } from "./panels.js";

const box = $("marketBox");
const MOST = CONFIG.trade.max;
let tab = "take";
let draft = null;   // the offer being put together: {give, amount, want, ask}

const taking = id => orders.accept.some(o => o.id === id);
export function untake(id) { orders.accept = orders.accept.filter(o => o.id !== id); }

const button = (text, data, off, look = "") =>
  `<button type="button" class="act ${look}" ${data} ${off ? "disabled" : ""}>${text}</button>`;
const swap = o => `${goods(o.give, o.amount)} for ${goods(o.want, o.ask)}`;

// ---------- Other towns' offers ----------
function offerCard(o) {
  const mine = taking(o.id), reason = mine ? null : checkAccept(state, orders, o);
  return card(`trade offer ${mine ? "taken" : ""}`, "",
    `<div><p class="price">Get ${goods(o.give, o.amount)}</p><p class="price">for ${goods(o.want, o.ask)}</p>
      <small>${count(o.days, "day")} each way, arrives day ${state.day + o.days}</small>
      ${mine ? `<small class="yes">✓ Taking it</small>` : ""}${reason ? `<small class="warn">${reason}</small>` : ""}</div>`
    + button(mine ? "Undo" : "Take", `data-take="${o.id}" aria-label="${mine ? "Stop taking" : "Take"}: ${o.amount} ${o.give} for ${o.ask} ${o.want}"`,
      reason, mine ? "less" : ""));
}

function takeTab() {
  const offers = market(match, 0);
  if (!offers.length) return `<p>No offers from other towns today. An offer shows up the day after it is posted.</p>`;
  return offers.map(offerCard).join("")
    + `<p>Offers don't say who made them. Goods change hands after the day's fighting, so a raid on either town shrinks the trade. If a closer town takes the same offer, you pay nothing.</p>`;
}

// ---------- My offers ----------
function newDraft() {
  const have = available(state, orders);
  const ranked = Object.keys(RESOURCES).sort((a, b) => have[b] - have[a]);
  return { give: ranked[0], amount: 100, want: ranked[2], ask: 100 };
}

const picker = (side, chosen) => `<div class="actRow picker">${Object.entries(RESOURCES).map(([id, [icon, name]]) =>
  `<button type="button" class="pick ${id === chosen ? "on" : ""}" data-${side}="${id}" aria-pressed="${id === chosen}">${icon} ${name}</button>`).join("")}</div>`;

const stepper = (side, value, low, high) => `<div class="actRow stepper amountRow">${[-50, -10].map(n =>
    button(`−${-n}`, `data-${side}-step="${n}"`, value <= low, "less")).join("")}<b>${value}</b>${[10, 50].map(n =>
    button(`+${n}`, `data-${side}-step="${n}"`, value >= high)).join("")}</div>`;

function form() {
  if (orders.offer) return card("trade", "Posting tonight",
    `<p class="price">${swap(orders.offer)}</p><p>Others can take it from tomorrow. The ${orders.offer.give} stays in your storage, where raiders can take it, until then. You can post one offer a day.</p>`);
  const [low, high] = askRange(draft.amount);
  return card("trade", "Make an offer",
    `<p><strong>You give</strong> <small>up to ${MOST}</small></p>${picker("give", draft.give)}${stepper("amount", draft.amount, 10, MOST)}
    <p><strong>You ask for</strong> <small>${low} to ${high}</small></p>${picker("want", draft.want)}${stepper("ask", draft.ask, low, high)}`);
}

function openCard(o) {
  const have = state.resources[o.give];
  return card("trade", "Your open offer", `<p class="price">${swap(o)}</p><p>${o.left > 1
    ? `Can be taken for ${o.left} more days.` : `Last day. If nobody takes it, your ${o.give} is free again tomorrow.`}</p>`
    + (have >= o.amount ? "" : `<p class="warn">${have
      ? `You only have ${have} ${o.give} in storage, so a buyer would get that much at the same rate.`
      : `You have no ${o.give} in storage. If it is taken now, the offer is cancelled.`}</p>`));
}

function yoursTab() {
  const coming = [...state.shipments].sort((a, b) => a.arrive - b.arrive);
  return form() + myOffers(match, 0).map(openCard).join("")
    + (coming.length ? card("trade", "On the way", coming.map(s =>
      `<p>${goods(s.res, s.amount)} arrives on day ${s.arrive}</p>`).join("")) : "");
}

// ---------- The panel and its button ----------
// The button under my offers: posts the offer being put together, or takes back tonight's.
function postButton() {
  const go = $("marketGo"), warn = $("marketWarn");
  const reason = tab === "yours" && !orders.offer ? checkOffer(state, orders, draft) : null;
  go.hidden = tab !== "yours" || state.over;
  go.disabled = !!reason;
  go.textContent = orders.offer ? "Remove this offer" : "Post this offer";
  go.classList.toggle("less", !!orders.offer);
  warn.hidden = !reason || state.over;
  warn.textContent = reason || "";
}

// Called whenever the town is drawn again. `columns` are the resource cards for the bottom.
export function renderMarket(columns) {
  const offers = tut || state.over ? [] : market(match, 0);
  const open = offers.filter(o => !taking(o.id)).length;
  $("marketButton").innerHTML = `<span aria-hidden="true">⇄</span>Market${open ? `<b aria-label="${count(open, "offer")}">${open}</b>` : ""}`;
  $("marketRes").innerHTML = columns;
  if (!box.open) return;
  draft ||= newDraft();
  $("marketTabs").innerHTML = [["take", `Take an offer (${offers.length})`], ["yours", "Your offers"]].map(([id, text]) =>
    `<button type="button" data-tab="${id}" class="${id === tab ? "on" : ""}" aria-current="${id === tab}">${text}</button>`).join("");
  $("marketBody").innerHTML = state.over ? `<p>The game is over.</p>` : tab === "take" ? takeTab() : yoursTab();
  postButton();
}

export function openMarket(which) {
  select();
  if (which) tab = which;
  draft = null;
  box.showModal();
  render();
  $("marketBody").scrollTop = 0;
}

// Keeps an asking price within half to double of what is given.
const fit = () => {
  const [low, high] = askRange(draft.amount);
  draft.ask = Math.max(low, Math.min(high, draft.ask));
};

$("marketBody").addEventListener("click", e => {
  const tapped = e.target.closest("button");
  if (!tapped || tapped.disabled) return;
  const { take, give, want, amountStep, askStep } = tapped.dataset;
  if (take !== undefined) {
    const id = +take;
    const offer = market(match, 0).find(o => o.id === id);
    if (taking(id)) untake(id);
    else if (offer && !checkAccept(state, orders, offer)) orders.accept.push(offer);
  }
  // Picking what is already on the other side swaps the two.
  if (give) { if (give === draft.want) draft.want = draft.give; draft.give = give; }
  if (want) { if (want === draft.give) draft.give = draft.want; draft.want = want; }
  if (amountStep) { draft.amount = Math.max(10, Math.min(MOST, draft.amount + +amountStep)); fit(); }
  if (askStep) { draft.ask += +askStep; fit(); }
  render();
  place();
});
$("marketGo").addEventListener("click", () => {
  if (orders.offer) { draft = orders.offer; orders.offer = null; }
  else if (!checkOffer(state, orders, draft)) orders.offer = { ...draft };
  render();
  place();
  $("marketBody").scrollTop = 0;
});
$("marketTabs").addEventListener("click", e => {
  const tapped = e.target.closest("button");
  if (!tapped) return;
  tab = tapped.dataset.tab;
  render();
  $("marketBody").scrollTop = 0;
});
$("marketButton").addEventListener("click", () => openMarket());
$("marketClose").addEventListener("click", () => box.close());
$("marketRes").addEventListener("click", e => {
  const tapped = e.target.closest(".res");
  if (tapped) showResource(tapped.dataset.res);
});
