// @vitest-environment jsdom
// VS-120: deleting an investment account removes its holdings, so they have to be read again.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useAccountActions } from "./useAccountActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function deleteAccount(invoke: () => Promise<unknown>, refreshHoldings: () => Promise<void>) {
  const setStatus = vi.fn();
  let actions!: ReturnType<typeof useAccountActions>;
  function Probe() {
    actions = useAccountActions({ invoke: invoke as never, refresh: vi.fn(), refreshHoldings, setStatus, accounts: [] });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  await act(async () => { await actions.handleDeleteAccount(1); });
  act(() => root.unmount());
  return setStatus;
}

it("reads holdings again after an account is deleted", async () => {
  const refreshHoldings = vi.fn(async () => {});
  const setStatus = await deleteAccount(async () => 2, refreshHoldings);
  expect(refreshHoldings).toHaveBeenCalledTimes(1);
  expect(setStatus).toHaveBeenCalledWith("Deleted account and 2 transactions.", "success");
});

it("does not read them when the delete fails", async () => {
  const refreshHoldings = vi.fn(async () => {});
  await deleteAccount(async () => { throw new Error("no"); }, refreshHoldings);
  expect(refreshHoldings).not.toHaveBeenCalled();
});

it("still reports the delete when a newer holdings read replaces this one", async () => {
  const setStatus = await deleteAccount(async () => 1, async () => { throw { code: "superseded" }; });
  expect(setStatus).toHaveBeenCalledWith("Deleted account and 1 transaction.", "success");
});
