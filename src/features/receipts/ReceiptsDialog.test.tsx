// @vitest-environment jsdom
//
// The receipts window for one transaction (VS-47): list, add, view, save a copy, remove.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Transaction } from "../../shared/lib/types";

const invoke = vi.fn();
const open = vi.fn();
const save = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: (...args: unknown[]) => open(...args), save: (...args: unknown[]) => save(...args) }));

import { ReceiptsDialog } from "./ReceiptsDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const transaction = { id: 41, description: "Corner Hardware" } as Transaction;
const photo = { id: 7, transaction_id: 41, name: "hardware.jpg", kind: "jpeg", byte_size: 204800, added_at: "2026-09-20 10:00:00" };
const pdf = { id: 8, transaction_id: 41, name: "invoice.pdf", kind: "pdf", byte_size: 3 * 1024 * 1024, added_at: "2026-09-20 10:00:00" };

describe("ReceiptsDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  let stored: (typeof photo)[];
  let addError: string | null;
  const onClose = vi.fn();
  const onChanged = vi.fn();

  beforeEach(() => {
    stored = [];
    addError = null;
    onClose.mockReset();
    onChanged.mockReset();
    open.mockReset();
    save.mockReset();
    invoke.mockReset().mockImplementation(async (command: string, args: Record<string, unknown>) => {
      if (command === "get_transaction_context") return { contractVersion: 1, generation: 2, sessionRevision: 9 };
      if (command === "list_receipts") return [...stored];
      if (command === "add_receipt") {
        if (addError) throw addError;
        stored.push(photo);
        return photo;
      }
      if (command === "remove_receipt") {
        stored = stored.filter((r) => r.id !== args.receiptId);
        return null;
      }
      if (command === "receipt_preview")
        return { page_count: args.receiptId === pdf.id ? 2 : 1, data_url: `data:image/png;base64,page${args.page}` };
      return null;
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function show(isProtected = false) {
    await act(async () => {
      root.render(<ReceiptsDialog transaction={transaction} isProtected={isProtected} onClose={onClose} onChanged={onChanged} />);
    });
  }

  const text = () => document.body.textContent ?? "";
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
  async function click(name: string) {
    const found = button(name);
    expect(found, `button ${name}`).toBeTruthy();
    await act(async () => found!.click());
  }
  const sent = (command: string) => invoke.mock.calls.filter((c) => c[0] === command).map((c) => c[1]);
  const picture = () => document.querySelector<HTMLImageElement>(".receipt-preview img");

  it("says there are no receipts yet", async () => {
    await show();
    expect(text()).toContain("No receipts yet.");
    expect(sent("list_receipts")[0]).toMatchObject({ transactionId: 41, expectedSessionRevision: 9 });
  });

  it("adds the picked file and lists it with its size", async () => {
    open.mockResolvedValue("C:\\scans\\hardware.jpg");
    await show();
    await click("Add receipt");
    expect(open.mock.calls[0][0]).toMatchObject({ multiple: false, filters: [{ extensions: ["jpg", "jpeg", "png", "pdf"] }] });
    expect(sent("add_receipt")[0]).toMatchObject({ transactionId: 41, path: "C:\\scans\\hardware.jpg", expectedSessionRevision: 9 });
    expect(text()).toContain("hardware.jpg");
    expect(text()).toContain("200 KB");
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the file picker is cancelled", async () => {
    open.mockResolvedValue(null);
    await show();
    await click("Add receipt");
    expect(sent("add_receipt")).toHaveLength(0);
  });

  it("shows why a file was refused", async () => {
    open.mockResolvedValue("C:\\scans\\huge.jpg");
    addError = "That file is over 10 MB.";
    await show();
    await click("Add receipt");
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("That file is over 10 MB.");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("keeps a refusal in the footer, where scrolling a tall picture can't hide it", async () => {
    open.mockResolvedValue("C:\\scans\\huge.jpg");
    addError = "That file is over 10 MB.";
    await show();
    await click("Add receipt");
    expect(document.querySelector('.modal-footer [role="alert"]')?.textContent).toBe("That file is over 10 MB.");
  });

  it("says a receipt is being added until it has been", async () => {
    open.mockResolvedValue("C:\\scans\\hardware.jpg");
    let finish = () => {};
    const answer = invoke.getMockImplementation()!;
    invoke.mockImplementation(async (command: string, args: Record<string, unknown>) => {
      if (command === "add_receipt") await new Promise<void>((resolve) => (finish = resolve));
      return answer(command, args);
    });
    await show();
    await click("Add receipt");
    expect(document.querySelector('.modal-footer [role="status"]')?.textContent).toBe("Adding receipt…");
    await act(async () => finish());
    expect(document.querySelector('.modal-footer [role="status"]')?.textContent).toBe("");
    expect(document.activeElement).toBe(button("Add receipt"));
  });

  it("says when a copy was saved, and not when the save window is closed", async () => {
    stored = [photo];
    save.mockResolvedValueOnce(null).mockResolvedValueOnce("D:\\kept\\hardware.jpg");
    await show();
    await click("Save a copy of hardware.jpg");
    expect(text()).not.toContain("Copy saved.");
    await click("Save a copy of hardware.jpg");
    expect(document.querySelector('.modal-footer [role="status"]')?.textContent).toBe("Copy saved.");
  });

  it("stops saying a copy was saved once another question is asked", async () => {
    stored = [photo];
    save.mockResolvedValue("D:\\kept\\hardware.jpg");
    await show();
    await click("Save a copy of hardware.jpg");
    await click("Remove hardware.jpg");
    expect(text()).not.toContain("Copy saved.");
  });

  it("stops saying a copy was saved once a receipt is viewed", async () => {
    stored = [photo];
    save.mockResolvedValue("D:\\kept\\hardware.jpg");
    await show();
    await click("Save a copy of hardware.jpg");
    await click("View hardware.jpg");
    expect(text()).not.toContain("Copy saved.");
  });

  it("keeps saying a receipt is being added while another is viewed", async () => {
    stored = [pdf];
    open.mockResolvedValue("C:\\scans\\hardware.jpg");
    let finish = () => {};
    const answer = invoke.getMockImplementation()!;
    invoke.mockImplementation(async (command: string, args: Record<string, unknown>) => {
      if (command === "add_receipt") await new Promise<void>((resolve) => (finish = resolve));
      return answer(command, args);
    });
    await show();
    await click("Add receipt");
    await click("View invoice.pdf");
    expect(document.querySelector('.modal-footer [role="status"]')?.textContent).toBe("Adding receipt…");
    await act(async () => finish());
  });

  it("asks before removing", async () => {
    stored = [photo];
    await show();
    await click("Remove hardware.jpg");
    expect(text()).toContain("Remove this receipt? Older backups will still have it.");
    expect(sent("remove_receipt")).toHaveLength(0);
    await click("Keep it");
    expect(sent("remove_receipt")).toHaveLength(0);
    await click("Remove hardware.jpg");
    await click("Remove receipt");
    expect(sent("remove_receipt")[0]).toMatchObject({ receiptId: 7 });
    expect(text()).toContain("No receipts yet.");
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("leaves the keyboard on a button after a removal is called off", async () => {
    stored = [photo];
    await show();
    await click("Remove hardware.jpg");
    await click("Keep it");
    expect(document.activeElement).toBe(button("Add receipt"));
  });

  it("saves a copy straight away when the profile is not protected", async () => {
    stored = [photo];
    save.mockResolvedValue("D:\\kept\\hardware.jpg");
    await show(false);
    await click("Save a copy of hardware.jpg");
    expect(text()).not.toContain("password protected");
    expect(save.mock.calls[0][0]).toMatchObject({ defaultPath: "hardware.jpg", filters: [{ extensions: ["jpg", "jpeg"] }] });
    expect(sent("save_receipt_copy")[0]).toMatchObject({ receiptId: 7, destination: "D:\\kept\\hardware.jpg", expectedSessionRevision: 9 });
  });

  it("warns first when the profile is protected", async () => {
    stored = [photo];
    save.mockResolvedValue("D:\\kept\\hardware.jpg");
    await show(true);
    await click("Save a copy of hardware.jpg");
    expect(text()).toContain("The saved copy won't be password protected. Anyone who can open it can read it.");
    expect(save).not.toHaveBeenCalled();
    await click("Save the copy");
    expect(sent("save_receipt_copy")).toHaveLength(1);
  });

  it("suggests a name ending that matches what is stored", async () => {
    stored = [{ ...photo, name: "scan.png" }];
    save.mockResolvedValue(null);
    await show();
    await click("Save a copy of scan.png");
    expect(save.mock.calls[0][0]).toMatchObject({ defaultPath: "scan.jpg" });
    expect(sent("save_receipt_copy")).toHaveLength(0);
  });

  it("draws each PDF page as it is asked for", async () => {
    stored = [pdf];
    await show();
    await click("View invoice.pdf");
    expect(picture()?.src).toBe("data:image/png;base64,page0");
    expect(text()).toContain("Page 1 of 2");
    await click("Next page");
    expect(picture()?.src).toBe("data:image/png;base64,page1");
    expect(sent("receipt_preview").map((a) => a.page)).toEqual([0, 1]);
  });

  it("keeps the window's buttons and the page buttons in reach above a tall page", async () => {
    stored = [pdf];
    await show();
    await click("View invoice.pdf");
    for (const name of ["Close", "Add receipt"]) expect(button(name)!.closest(".modal-footer"), name).toBeTruthy();
    const next = button("Next page")!;
    expect(next.compareDocumentPosition(picture()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("drops the picture when the window closes, and when its receipt is removed", async () => {
    stored = [photo];
    await show();
    await click("View hardware.jpg");
    expect(picture()).toBeTruthy();
    await click("Remove hardware.jpg");
    await click("Remove receipt");
    expect(picture()).toBeNull();
    act(() => root.render(<></>));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
