// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { keepOnScreen } from "./TransactionsPageActions";

vi.mock("../../shared/lib/isPhone", () => ({ isPhone: () => true }));

function menu(buttonRight: number) {
  const button = document.createElement("div");
  const panel = document.createElement("div");
  button.append(panel);
  button.getBoundingClientRect = () => ({ right: buttonRight }) as DOMRect;
  Object.defineProperty(panel, "offsetWidth", { value: 200 });
  keepOnScreen(panel);
  return panel.style;
}

test("the More menu opens rightwards only when opening leftwards would leave the screen", () => {
  expect(menu(90).left).toBe("0px");
  expect(menu(90).right).toBe("auto");
  expect(menu(370).left).toBe("");
});
