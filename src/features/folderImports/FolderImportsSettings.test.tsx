// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { FolderImportsSettings } from "./FolderImportsSettings";
import type { FolderImports } from "./folderImportsApi";
import type { Account } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = { id: 2, name: "Max Checking", hidden: false } as Account;

describe("FolderImportsSettings", () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => cleanup?.());

  async function render(initial: Omit<FolderImports, "seen_activity_id">, pickFolder = vi.fn(async () => "D:\\Exports")) {
    let current: FolderImports = { ...initial, seen_activity_id: 0 };
    const call = vi.fn(async (command: string, args?: Record<string, unknown>) => {
      if (command === "get_folder_imports") return current;
      if (command === "set_folder_import_folder") {
        current = { ...current, folder: String(args?.dir) };
        return args?.dir;
      }
      if (command === "save_folder_import_mapping") {
        const input = args?.mapping as { id: number | null };
        if (input.id !== null) return input.id;
        current = {
          ...current,
          mappings: [{ id: 7, account_id: 2, account_name: "Max Checking", account_usable: true, stem: "Bank Max Checking", extensions: ["csv", "xlsx"], invert_amounts: true, initial_cutoff: null, watermark: null }],
        };
        return 7;
      }
      if (command === "delete_folder_import_mapping") {
        current = { ...current, mappings: current.mappings.filter((m) => m.id !== args?.id) };
        return undefined;
      }
      if (command === "clear_folder_import_watermark") {
        current = { ...current, mappings: current.mappings.map((m) => (m.id === args?.id ? { ...m, watermark: null } : m)) };
        return undefined;
      }
      return undefined;
    });
    const onChanged = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<FolderImportsSettings accounts={[account]} call={call as never} pickFolder={pickFolder} onChanged={onChanged} />));
    cleanup = () => {
      act(() => root.unmount());
      container.remove();
    };
    return { call, onChanged, pickFolder };
  }

  const toggle = () => document.querySelector<HTMLInputElement>("[data-folder-imports-toggle] input")!;
  /** Picks an account in the new name's Account menu. */
  const chooseAccount = async (name: string) => {
    const trigger = document.querySelector<HTMLButtonElement>("[data-folder-mapping='new'] [aria-haspopup='menu']")!;
    await act(async () => trigger.click());
    const option = [...document.querySelectorAll<HTMLElement>("[role='menuitemradio']")].find((o) => o.textContent === name)!;
    await act(async () => option.click());
  };
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  /** Opens a saved name's row (its fields are hidden until then). */
  const openRow = async (id: number) => act(async () => button(`[data-folder-toggle='${id}']`).click());

  it("starts off, and can't be turned on until a folder and an export name exist", async () => {
    await render({ enabled: false, folder: null, folder_missing: false, mappings: [], pending: [] });
    expect(document.querySelector("[data-setting-card='folder-imports']")).not.toBeNull();
    expect(toggle().checked).toBe(false);
    expect(toggle().disabled).toBe(true);
    expect(document.body.textContent).toContain("Choose a folder and add at least one export name first.");
  });

  it("chooses the folder through the picker and saves an export name with its account, convention and start choice", async () => {
    const { call, onChanged } = await render({ enabled: false, folder: null, folder_missing: false, mappings: [], pending: [] });
    await act(async () => button("[data-folder-choose]").click());
    expect(call).toHaveBeenCalledWith("set_folder_import_folder", { dir: "D:\\Exports" });
    await act(async () => button("[data-folder-add-mapping]").click());
    const stem = document.querySelector<HTMLInputElement>("[data-folder-stem]")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(stem, "Bank Max Checking_");
      stem.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => document.querySelector<HTMLInputElement>("[data-folder-include-existing]")!.click());
    await chooseAccount("Max Checking");
    await act(async () => button("[data-folder-save-mapping]").click());
    expect(call).toHaveBeenCalledWith("save_folder_import_mapping", {
      mapping: { id: null, account_id: 2, stem: "Bank Max Checking_", extensions: ["csv", "xlsx"], invert_amounts: false, initial_cutoff: null },
    });
    expect(onChanged).toHaveBeenCalled();
    expect(toggle().disabled).toBe(false);
  });

  it("shows a deleted or hidden account as needing a new one", async () => {
    await render({
      enabled: true,
      folder: "D:\\Exports",
      folder_missing: true,
      mappings: [{ id: 7, account_id: 9, account_name: null, account_usable: false, stem: "Bank", extensions: ["csv"], invert_amounts: false, initial_cutoff: "2026-11-01", watermark: "2026-11-18" }],
      pending: [],
    });
    // The problem shows on the collapsed line, before the row is opened.
    expect(document.querySelector("[data-folder-mapping='7']")!.textContent).toContain("deleted or hidden");
    expect(document.body.textContent).toContain("can't be found right now");
    await openRow(7);
    expect(document.body.textContent).toContain("The newest export imported so far");
  });

  it("starts a new name a week back, so a recent export already saved isn't skipped, and says what the date does", async () => {
    const { call } = await render({ enabled: false, folder: "D:\\Exports", folder_missing: false, mappings: [], pending: [] });
    await act(async () => button("[data-folder-add-mapping]").click());
    const stem = document.querySelector<HTMLInputElement>("[data-folder-stem]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(stem, "Bank");
      stem.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("Exports dated before this are skipped");
    await chooseAccount("Max Checking");
    await act(async () => button("[data-folder-save-mapping]").click());
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const iso = `${weekAgo.getFullYear()}-${String(weekAgo.getMonth() + 1).padStart(2, "0")}-${String(weekAgo.getDate()).padStart(2, "0")}`;
    expect(call).toHaveBeenCalledWith("save_folder_import_mapping", { mapping: expect.objectContaining({ initial_cutoff: iso }) });
  });

  it("labels each name's fields by that name and groups its choices", async () => {
    await render({
      enabled: true,
      folder: "D:\\Exports",
      folder_missing: false,
      mappings: [
        { id: 7, account_id: 2, account_name: "Max Checking", account_usable: true, stem: "Bank Max Checking", extensions: ["csv"], invert_amounts: false, initial_cutoff: null, watermark: null },
        { id: 8, account_id: 2, account_name: "Max Checking", account_usable: false, stem: "Card", extensions: ["csv"], invert_amounts: false, initial_cutoff: null, watermark: null },
      ],
      pending: [],
    });
    // A menu's label also reads out its choice ("<name>: <choice>").
    const labelsNow = () => [...document.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")!.split(":")[0]);
    await openRow(7);
    expect(labelsNow()).toContain("Account for Bank Max Checking exports");
    await openRow(8);
    expect(labelsNow()).toContain("Account for Card exports");
    expect(labelsNow()).toContain("How amounts read in Card exports");
    const legends = [...document.querySelectorAll("[data-folder-mapping='8'] fieldset legend")].map((l) => l.textContent);
    expect(legends).toEqual(["File types", "Which exports"]);
    expect(document.querySelector("[data-folder-mapping='8'] [role='alert']")!.className).toContain("import-review-notice");
  });

  const saved = (id: number, stem: string, watermark: string | null = null) => ({
    id,
    account_id: 2,
    account_name: "Max Checking",
    account_usable: true,
    stem,
    extensions: ["csv"],
    invert_amounts: false,
    initial_cutoff: null,
    watermark,
  });

  const typeInto = async (input: HTMLInputElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("starts a new export name with no account chosen, so the right one is picked on purpose", async () => {
    await render({ enabled: false, folder: "D:/Exports", folder_missing: false, mappings: [], pending: [] });
    await act(async () => button("[data-folder-add-mapping]").click());
    const trigger = document.querySelector<HTMLButtonElement>("[data-folder-mapping='new'] [aria-haspopup='menu']")!;
    expect(trigger.textContent).toContain("Choose an account");
    await typeInto(document.querySelector<HTMLInputElement>("[data-folder-stem]")!, "Bank");
    expect(button("[data-folder-save-mapping]").disabled).toBe(true);
    await chooseAccount("Max Checking");
    expect(button("[data-folder-save-mapping]").disabled).toBe(false);
  });

  it("lays setup out in order: folder, then export names, then turning it on", async () => {
    await render({ enabled: false, folder: null, folder_missing: false, mappings: [], pending: [] });
    const steps = [...document.querySelectorAll("[data-folder-step]")].map((s) => s.textContent);
    expect(steps).toEqual(["1. Choose the folder", "2. Name your exports", "3. Turn it on"]);
    const order = ["[data-folder-choose]", "[data-folder-add-mapping]", "[data-folder-imports-toggle]"].map((s) => document.querySelector(s)!);
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps unsaved names and edits when something else in the card is saved", async () => {
    await render({ enabled: false, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card"), saved(6, "Savings")], pending: [] });
    await openRow(5);
    await typeInto(document.querySelector<HTMLInputElement>("[data-folder-mapping='5'] [data-folder-stem]")!, "Card edited");
    await act(async () => button("[data-folder-add-mapping]").click());
    await typeInto(document.querySelector<HTMLInputElement>("[data-folder-mapping='new'] [data-folder-stem]")!, "Half typed");
    await openRow(6);
    await act(async () => button("[data-folder-mapping='6'] [data-folder-save-mapping]").click());
    await openRow(5);
    expect(document.querySelector<HTMLInputElement>("[data-folder-mapping='5'] [data-folder-stem]")!.value).toBe("Card edited");
    expect(document.querySelector<HTMLInputElement>("[data-folder-mapping='new'] [data-folder-stem]")!.value).toBe("Half typed");
  });

  it("asks before removing an export name or stopping using the folder", async () => {
    const { call } = await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card")], pending: [] });
    await openRow(5);
    await act(async () => button("[data-folder-remove-mapping='5']").click());
    expect(call).not.toHaveBeenCalledWith("delete_folder_import_mapping", expect.anything());
    await act(async () => button("[data-folder-confirm-remove-mapping='5']").click());
    expect(call).toHaveBeenCalledWith("delete_folder_import_mapping", { id: 5 });
    await act(async () => button("[data-folder-stop]").click());
    expect(call).not.toHaveBeenCalledWith("set_folder_import_folder", { dir: null });
    await act(async () => button("[data-folder-confirm-stop]").click());
    expect(call).toHaveBeenCalledWith("set_folder_import_folder", { dir: null });
  });

  it("can start an export name over from its start date", async () => {
    const { call } = await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card", "2099-01-01")], pending: [] });
    await openRow(5);
    expect(document.body.textContent).toContain("The newest export imported so far");
    await act(async () => button("[data-folder-clear-watermark='5']").click());
    expect(call).toHaveBeenCalledWith("clear_folder_import_watermark", { id: 5 });
    expect(document.body.textContent).not.toContain("The newest export imported so far");
  });

  it("says the folder was chosen, not that it is being watched, while watching is off", async () => {
    await render({ enabled: false, folder: null, folder_missing: false, mappings: [], pending: [] });
    await act(async () => button("[data-folder-choose]").click());
    const text = document.body.textContent!;
    expect(text).toContain("Folder chosen: D:\\Exports. Turn on watching in step 3 when you're ready.");
    expect(text).not.toContain("Watching D:\\Exports");
    expect(text).toContain("Add and save at least one export name first.");
    expect(text).not.toContain("Choose a folder and add at least one export name first.");
  });

  it("says the folder is being watched when watching is already on", async () => {
    await render({ enabled: true, folder: "D:\\Old", folder_missing: false, mappings: [saved(5, "Card")], pending: [] });
    await act(async () => button("[data-folder-choose]").click());
    expect(document.body.textContent).toContain("Watching D:\\Exports.");
  });

  it("shows each saved name as one summary line and opens its fields on request", async () => {
    await render({
      enabled: true,
      folder: "D:/Exports",
      folder_missing: false,
      mappings: [{ ...saved(5, "Card"), invert_amounts: true, extensions: ["csv", "xlsx"], initial_cutoff: "2026-11-19" }],
      pending: [],
    });
    const row = document.querySelector("[data-folder-mapping='5']")!;
    for (const part of ["Card", "Max Checking", "Flipped signs", "CSV, Excel", "From Nov 19, 2026"]) expect(row.textContent).toContain(part);
    expect(row.querySelector("[data-folder-stem]")).toBeNull();
    expect(button("[data-folder-toggle='5']").getAttribute("aria-expanded")).toBe("false");
    await openRow(5);
    expect(button("[data-folder-toggle='5']").getAttribute("aria-expanded")).toBe("true");
    expect(row.querySelector("[data-folder-stem]")).not.toBeNull();
  });

  it("keeps one saved name open at a time", async () => {
    await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card"), saved(6, "Savings")], pending: [] });
    await openRow(5);
    await openRow(6);
    expect(document.querySelector("[data-folder-mapping='5'] [data-folder-stem]")).toBeNull();
    expect(document.querySelector("[data-folder-mapping='6'] [data-folder-stem]")).not.toBeNull();
  });

  it("says unsaved edits on the collapsed line and keeps them", async () => {
    await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card"), saved(6, "Savings")], pending: [] });
    await openRow(5);
    await typeInto(document.querySelector<HTMLInputElement>("[data-folder-mapping='5'] [data-folder-stem]")!, "Card edited");
    await openRow(6);
    expect(document.querySelector("[data-folder-mapping='5']")!.textContent).toContain("Unsaved changes");
    expect(document.querySelector("[data-folder-mapping='5']")!.textContent).toContain("Card edited");
    await openRow(5);
    expect(document.querySelector<HTMLInputElement>("[data-folder-mapping='5'] [data-folder-stem]")!.value).toBe("Card edited");
  });

  it("closes a name after it is saved, and leaves a new name open until then", async () => {
    await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card")], pending: [] });
    await openRow(5);
    await act(async () => button("[data-folder-mapping='5'] [data-folder-save-mapping]").click());
    expect(document.querySelector("[data-folder-mapping='5'] [data-folder-stem]")).toBeNull();
    await act(async () => button("[data-folder-add-mapping]").click());
    expect(document.querySelector("[data-folder-mapping='new'] [data-folder-stem]")).not.toBeNull();
    expect(document.querySelector("[data-folder-toggle='new']")).toBeNull();
  });

  it("puts focus on the saved name's summary line when saving folds it away", async () => {
    await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card"), saved(6, "Savings")], pending: [] });
    await openRow(5);
    const save = button("[data-folder-mapping='5'] [data-folder-save-mapping]");
    act(() => save.focus());
    await act(async () => save.click());
    expect(document.activeElement).toBe(button("[data-folder-toggle='5']"));
  });

  it("explains the Amounts choice once, not on every name", async () => {
    await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card"), saved(6, "Savings")], pending: [] });
    await openRow(5);
    await act(async () => button("[data-folder-add-mapping]").click());
    const text = document.querySelector("[data-folder-imports-settings]")!.textContent!;
    expect(text.split("Most checking and savings exports").length - 1).toBe(1);
  });

  it("explains export names with examples, the amounts choice and the week-back start, and confirms removals in red", async () => {
    await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card")], pending: [] });
    await openRow(5);
    const examples =[...document.querySelectorAll(".folder-settings-examples li code")].map((c) => c.textContent);
    expect(examples).toEqual([
      "Bank Max Checking_2026-11-18.csv",
      "Bank Max Checking_2026-11-11_to_2026-11-18.csv",
      "Bank Max Checking - 2026-11-11 to 2026-11-18.csv",
      "Bank Max Checking - Nov 11 to Nov 18, 2026.csv",
    ]);
    const text = document.body.textContent!;
    expect(text).toContain("An export name is the start of the file name your bank uses, before the date. For example, the export name Bank Max Checking matches files named:");
    expect(text).toContain("Most checking and savings exports show money you spend with a minus sign. Many credit card exports don't. Choose “flip the signs” for those.");
    // A saved name keeps the short hint; only a new one explains the week back.
    expect(text).not.toContain("A new name starts a week back");
    await act(async () => button("[data-folder-add-mapping]").click());
    expect(document.querySelector("[data-folder-mapping='new']")!.textContent).toContain(
      "Exports dated before this are skipped. A new name starts a week back, so exports you saved in the last few days are included.",
    );
    await act(async () => button("[data-folder-remove-mapping='5']").click());
    expect(button("[data-folder-confirm-remove-mapping='5']").className).toContain("btn-danger");
    await act(async () => button("[data-folder-stop]").click());
    expect(button("[data-folder-confirm-stop]").className).toContain("btn-danger");
  });

  it("gives Which exports its own full-width row", async () => {
    await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card")], pending: [] });
    await openRow(5);
    const fieldsets =[...document.querySelectorAll("[data-folder-mapping='5'] fieldset")];
    expect(fieldsets.find((f) => f.querySelector("legend")!.textContent === "Which exports")!.classList.contains("folder-settings-which")).toBe(true);
  });

  it("explains the newest imported export in plain words and offers to pick older exports up again", async () => {
    const { call } = await render({ enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card", "2099-01-01")], pending: [] });
    await openRow(5);
    expect(document.body.textContent).toContain("The newest export imported so far is dated Jan 1, 2099. Older exports are skipped so files you've been through aren't picked up again.");
    expect(button("[data-folder-clear-watermark='5']").textContent).toBe("Pick up older exports again");
    await act(async () => button("[data-folder-clear-watermark='5']").click());
    expect(call).toHaveBeenCalledWith("clear_folder_import_watermark", { id: 5 });
    expect(document.body.textContent).toContain("Done. Exports skipped as older are picked up again, except ones already imported or dismissed.");
  });

  it("lists every file Check the folder finds, including ones no name matches, and explains an empty folder", async () => {
    let matches: unknown[] = [{ file_name: "Random.csv", account_name: null, outcome: "no_match", reason: "Doesn't start with any of your export names, so it won't be picked up. Rename the file, or add its name above." }];
    const call = vi.fn(async (command: string) => {
      if (command === "get_folder_imports") return { enabled: true, folder: "D:/Exports", folder_missing: false, mappings: [saved(5, "Card")], pending: [], seen_activity_id: 0 };
      if (command === "test_folder_import_names") return matches;
      return undefined;
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<FolderImportsSettings accounts={[account]} call={call as never} />));
    cleanup = () => {
      act(() => root.unmount());
      container.remove();
    };
    await act(async () => button("[data-folder-check-names]").click());
    expect(document.querySelector("[data-folder-matches]")!.textContent).toContain("Random.csv: Doesn't start with any of your export names, so it won't be picked up. Rename the file, or add its name above.");
    matches = [];
    await act(async () => button("[data-folder-check-names]").click());
    expect(document.body.textContent).toContain("There are no CSV or Excel files in this folder yet.");
  });
});
