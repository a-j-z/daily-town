// The building blocks of the panels: cards and small tables.
import { RESOURCES } from "./shared.js";

export const card = (look, title, body, button = "", data = "") =>
  `<div class="card ${look}" ${data}>${title || button ? `<div class="cardHead"><span>${title}</span>${button}</div>` : ""}${body}</div>`;
export const cells = row => row.map(c => `<td>${c}</td>`).join("");
export const table = (head, rows, total) => `<table>${head.length ? `<tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>` : ""}
  ${rows.map(r => `<tr>${cells(r)}</tr>`).join("")}${total ? `<tr class="total">${cells(total)}</tr>` : ""}</table>`;
// A card in the plan that opens the place where its order can be changed.
export const editable = data => ({ data, link: `<button type="button" class="edit">Change ›</button>` });
export const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// An army or garrison in words: "8 soldiers and 2 scouts".
export const units = group => [group.soldiers && count(group.soldiers, "soldier"), group.scouts && count(group.scouts, "scout")]
  .filter(Boolean).join(" and ") || "nobody";
export const relics = n => `<i class=i-artifact></i> ${count(n, "artifact")}`;
export const resourceName = r => `${RESOURCES[r][0]} ${RESOURCES[r][1]}`;
export const goods = (r, n) => `${RESOURCES[r][0]} ${n} ${r}`;
export const amounts = loot => Object.entries(loot).filter(([, n]) => n)
  .map(([r, n]) => `${RESOURCES[r][0]} ${n} ${r}`).join(", ");
