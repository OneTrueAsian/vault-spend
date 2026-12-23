// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi, test, expect } from "vitest";
import { MobileSettings } from "./MobileSettings";
import { QuickSettingsContext } from "../shared/ui/SettingStar";
const { invoke, save }=vi.hoisted(()=>({invoke:vi.fn(),save:vi.fn()}));
vi.mock("@tauri-apps/api/core",()=>({invoke}));
vi.mock("@tauri-apps/plugin-dialog",()=>({save}));
(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,container:HTMLDivElement;
beforeEach(()=>{container=document.createElement("div");document.body.append(container);root=createRoot(container);invoke.mockReset();save.mockReset();invoke.mockImplementation((command:string)=>Promise.resolve(command==="mobile_server_status"?{running:true,origin:"https://192.168.1.4:8443",fingerprint:"PUBLIC",leafExpires:1900000000,error:null}:command==="mobile_network_interfaces"?[["Wi-Fi","192.168.1.4"]]:command==="mobile_list_devices"?[{id:"phone",label:"My phone",profiles:["personal"],lastSeen:1,expires:1900000000}]:command==="mobile_pairing_profiles"?[{id:"personal",name:"Personal"}]:command==="mobile_begin_pairing"?"a".repeat(64):command==="mobile_public_certificate"?{pem:"PUBLIC ROOT",fingerprint:"PUBLIC"}:null));});
afterEach(()=>{act(()=>root.unmount());container.remove();});
function button(name:string){return [...document.querySelectorAll("button")].find(b=>b.textContent===name)!;}
test("network remains opt in, uses a themed menu and creates an ephemeral QR",async()=>{
 await act(async()=>root.render(<MobileSettings/>));expect(invoke).not.toHaveBeenCalledWith("mobile_configure",expect.anything());
 expect(document.querySelector("select")).toBeNull();expect(document.body.textContent).toContain("Personal");
 await act(async()=>button("Pair a phone").click());expect(document.querySelector("svg")).not.toBeNull();expect(document.body.textContent).toContain("/mobile/#pair="+"a".repeat(64));
 expect(document.querySelector(".mobile-desktop-pair")!.textContent).toContain("Pair your phone. On your phone you should see: the secure viewer");
 await act(async()=>button("Cancel pairing").click());expect(document.querySelector("svg")).toBeNull();expect(invoke).toHaveBeenCalledWith("mobile_cancel_pairing");
});
test("revoke requires a confirmation and exports only the public certificate",async()=>{
 await act(async()=>root.render(<MobileSettings/>));await act(async()=>button("Revoke phone").click());expect(invoke).not.toHaveBeenCalledWith("mobile_revoke_device",expect.anything());
 await act(async()=>button("Confirm").click());expect(invoke).toHaveBeenCalledWith("mobile_revoke_device",{id:"phone"});
 save.mockResolvedValue("public.crt");await act(async()=>button("Export public certificate").click());expect(invoke).toHaveBeenCalledWith("mobile_export_certificate",{path:"public.crt"});
});
test("the card is anchored as mobile-snapshots, keeps its h2 title and offers a star", async () => {
 await act(async () => root.render(<QuickSettingsContext.Provider value={{ has: () => false, toggle: () => undefined }}><MobileSettings /></QuickSettingsContext.Provider>));
 const card = document.querySelector<HTMLElement>('[data-setting-card="mobile-snapshots"]')!;
 expect(card.hasAttribute("data-mobile-settings")).toBe(true);
 expect(card.querySelector("h2.reports-section-title")?.textContent?.trim()).toBe("Mobile snapshots");
 expect(card.querySelector('[aria-label="Add Mobile snapshots to Quick settings"]')).not.toBeNull();
});

test("Set up a phone sits right under the access status, and Pair a phone lives inside the phone setup section", async () => {
 await act(async () => root.render(<MobileSettings />));
 const card = document.querySelector<HTMLElement>("[data-mobile-settings]")!;
 const status = card.querySelector("[role=status]")!;
 const setUp = button("Set up a phone");
 expect(status.closest(".mobile-desktop-status")?.nextElementSibling?.contains(setUp)).toBe(true);
 const setupSection = [...card.querySelectorAll("details")].find((d) => d.querySelector("summary")?.textContent === "Phone setup and certificate trust")!;
 expect(setupSection.contains(button("Pair a phone"))).toBe(true);
 expect(card.querySelectorAll("details")[0].contains(button("Pair a phone"))).toBe(false);
});

test("a replaced phone certificate is explained above the setup button, and only then", async () => {
 const notice = "Vault Spend updated how your phone connects. Set up your phone again, and remove the old Vault Spend certificate from your phone's settings.";
 await act(async () => root.render(<MobileSettings />));
 expect(document.body.textContent).not.toContain(notice);
 const base = invoke.getMockImplementation()!;
 invoke.mockImplementation((command: string, args?: unknown) =>
  command === "mobile_server_status" ? Promise.resolve({ running: false, origin: null, fingerprint: null, leafExpires: null, error: null, trustReplaced: true }) : base(command, args));
 act(() => root.unmount());
 root = createRoot(container);
 await act(async () => root.render(<MobileSettings />));
 const text = [...document.querySelectorAll("[data-mobile-settings] p")].find((p) => p.textContent === notice)!;
 expect(text).toBeDefined();
 expect(text.compareDocumentPosition(button("Set up a phone")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("starting a pairing opens the setup section so the code is visible", async () => {
 await act(async () => root.render(<MobileSettings />));
 const setupSection = [...document.querySelectorAll("details")].find((d) => d.querySelector("summary")?.textContent === "Phone setup and certificate trust")!;
 expect(setupSection.open).toBe(false);
 await act(async () => button("Pair a phone").click());
 expect(setupSection.open).toBe(true);
 expect(setupSection.querySelector("svg")).not.toBeNull();
});

test("the phone app gets its own pairing code, only once the computer has a local name", async () => {
 await act(async () => root.render(<MobileSettings />));
 expect(button("Pair the phone app").disabled).toBe(true);
 expect(document.body.textContent).toContain("Run Set up a phone once");
 const base = invoke.getMockImplementation()!;
 const code = "vault-spend-app:1?i=test";
 invoke.mockImplementation((command: string, args?: unknown) =>
  command === "mobile_server_status" ? Promise.resolve({ running: true, origin: "https://vault-spend-abc.local:8443", fingerprint: "PUBLIC", leafExpires: 1900000000, error: null })
  : command === "mobile_begin_app_pairing" ? Promise.resolve(code) : base(command, args));
 act(() => root.unmount());
 root = createRoot(container);
 await act(async () => root.render(<MobileSettings />));
 await act(async () => button("Pair the phone app").click());
 expect(document.querySelector("[data-app-pairing] svg")).not.toBeNull();
 expect(document.querySelector("[data-app-pairing] code")?.textContent).toBe(code);
 await act(async () => button("Cancel app pairing").click());
 expect(document.querySelector("[data-app-pairing]")).toBeNull();
 expect(invoke).toHaveBeenCalledWith("mobile_cancel_pairing");
});

test("changes from a phone are offered only when available, and need a confirmation", async () => {
 await act(async () => root.render(<MobileSettings />));
 expect(document.body.textContent).not.toContain("changes from this phone");
 const base = invoke.getMockImplementation()!;
 let mayWrite = false;
 invoke.mockImplementation((command: string, args?: unknown) =>
  command === "mobile_list_devices" ? Promise.resolve([{id:"phone",label:"My phone",profiles:["personal"],lastSeen:1,expires:1900000000,canAllowChanges:true,mayWrite}]) : base(command, args));
 act(() => root.unmount());
 root = createRoot(container);
 await act(async () => root.render(<MobileSettings />));
 await act(async () => button("Allow changes from this phone").click());
 expect(invoke).not.toHaveBeenCalledWith("mobile_set_write_access", expect.anything());
 mayWrite = true;
 await act(async () => button("Confirm").click());
 expect(invoke).toHaveBeenCalledWith("mobile_set_write_access", { id: "phone", allowed: true });
 await act(async () => button("Stop changes from this phone").click());
 await act(async () => button("Confirm").click());
 expect(invoke).toHaveBeenCalledWith("mobile_set_write_access", { id: "phone", allowed: false });
});
