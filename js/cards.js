// The building blocks of the panels: cards and small tables.
import { RESOURCES } from "./shared.js";

export const card = (look, title, body, button = "") =>
  `<div class="card ${look}"><div class="cardHead"><span>${title}</span>${button}</div>${body}</div>`;
export const cells = row => row.map(c => `<td>${c}</td>`).join("");
export const table = (head, rows, total) => `<table>${head.length ? `<tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>` : ""}
  ${rows.map(r => `<tr>${cells(r)}</tr>`).join("")}${total ? `<tr class="total">${cells(total)}</tr>` : ""}</table>`;
export const resourceName = r => `${RESOURCES[r][0]} ${RESOURCES[r][1]}`;
export const amounts = loot => Object.entries(loot).filter(([, n]) => n)
  .map(([r, n]) => `${RESOURCES[r][0]} ${n} ${r}`).join(", ");
