// @vitest-environment jsdom
//
// Deleting an account also loses its transactions' receipts (VS-47), so the question says so.
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AccountEditDialog } from "./AccountEditDialog";
import type { Account } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = { id: 1, name: "Checking", account_type: "checking", member_id: null, institution: null, mask: null } as Account;

describe("AccountEditDialog", () => {
  let root: Root;
  afterEach(() => act(() => root.unmount()));

  it("says receipts go too when asking to delete", () => {
    const container = document.createElement("div");
    root = createRoot(container);
    act(() =>
      root.render(
        <AccountEditDialog account={account} familyMembers={[]} onSave={() => {}} onDelete={() => {}} onCancel={() => {}} startWithDeleteConfirm />,
      ),
    );
    expect(document.body.textContent).toContain("Delete this account, its transactions and their receipts?");
  });
});
