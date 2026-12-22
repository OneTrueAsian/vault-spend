// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { stackWideTables } from "./phoneTables";

const table = (attrs: string, heads: string[], cells: string[]) =>
  `<table ${attrs}><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody><tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr></tbody></table>`;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a wide table is marked to stack and each cell takes its column's heading, including tables drawn later", async () => {
  document.body.innerHTML = table('id="a"', ["Debt", "Balance ▼", "APR %", "Minimum payment"], ["Car Loan", "$15,333.53", "5.9", "0"]);
  const stop = stackWideTables(document.body);
  const labels = (id: string) => [...document.querySelectorAll(`#${id} td`)].map((td) => td.getAttribute("data-label"));
  expect(document.querySelector("#a")!.classList.contains("phone-stacked")).toBe(true);
  expect(labels("a")).toEqual(["Debt", "Balance", "APR %", "Minimum payment"]);
  document.body.insertAdjacentHTML("beforeend", table('id="b"', ["Year", "Income", "Spending", "Savings rate"], ["2026", "$1", "$2", "3%"]));
  await settled();
  expect(labels("b")).toEqual(["Year", "Income", "Spending", "Savings rate"]);
  stop();
});

test("a heading meant only for screen readers is not shown beside its cell", () => {
  document.body.innerHTML = table('id="c"', ["Holding", "Shares", "Price", '<span class="sr-only">Actions</span>'], ["FTIHX", "820", "$15.40", "Delete"]);
  stackWideTables(document.body)();
  expect(document.querySelector("#c td:last-child")!.hasAttribute("data-label")).toBe(false);
});

test("narrow tables, hidden ones, calendars and the two lists with their own phone layout are left alone", () => {
  const four = ["A", "B", "C", "D"];
  document.body.innerHTML =
    table('id="three"', ["Name", "Spent", "Share"], ["x", "$1", "2%"]) +
    `<div class="sr-only">${table('id="hidden"', four, four)}</div>` +
    table('class="calendar-grid"', four, four) +
    table('class="ledger recurring-table"', four, four) +
    `<div class="ledger-table-scroll">${table('class="ledger"', four, four)}</div>`;
  stackWideTables(document.body)();
  expect(document.querySelectorAll(".phone-stacked")).toHaveLength(0);
});

// "anywhere" let a squeezed column or button shrink to one letter a line.
test("phone text breaks only where a word cannot fit, never to shrink a column", () => {
  expect(readFileSync("src/app/Phone.css", "utf8")).not.toContain("overflow-wrap: anywhere");
});
