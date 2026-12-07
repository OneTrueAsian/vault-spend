// @vitest-environment jsdom
import {act} from "react";
import {createRoot,type Root} from "react-dom/client";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {MobileSetupWizard,SETUP_PHASE_LABEL} from "./MobileSetupWizard";
(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,container:HTMLDivElement;
const enable=vi.fn(),begin=vi.fn(),cancel=vi.fn(),pair=vi.fn(),close=vi.fn(),exportCertificate=vi.fn();
function button(name:string){return [...document.querySelectorAll("button")].find(b=>b.textContent===name)!;}
async function click(name:string){await act(async()=>button(name).click());}
async function render(origin:string|null="https://vault-spend-123456789012345678901234567890ab.local:8443"){
 await act(async()=>root.render(<MobileSetupWizard origin={origin} fingerprint="FULL FINGERPRINT" network="home" onNetwork={()=>undefined} networks={[{value:"home",label:"Home network"}]} onEnable={enable} onBegin={begin} onCancelSetup={cancel} onExport={exportCertificate} onPair={pair} onClose={close}/>));
}
beforeEach(()=>{container=document.createElement("div");document.body.append(container);root=createRoot(container);for(const fn of [enable,begin,cancel,pair,close,exportCertificate])fn.mockReset();enable.mockResolvedValue(undefined);begin.mockResolvedValue({url:"http://192.168.1.2:9999/setup/public/",expires:Date.now()/1000+600});cancel.mockResolvedValue(undefined);pair.mockResolvedValue(undefined);exportCertificate.mockResolvedValue(undefined);});
afterEach(()=>{act(()=>root.unmount());container.remove();});
test("does not enable or expose a bootstrap until the user reaches and confirms network setup",async()=>{
 await render();expect(enable).not.toHaveBeenCalled();expect(begin).not.toHaveBeenCalled();
 await click("Let’s get started");await click("My phone is on the home Wi-Fi");await click("Enable and show setup code");
 expect(enable).toHaveBeenCalledTimes(1);expect(begin).toHaveBeenCalledTimes(1);expect(document.querySelector("svg")).not.toBeNull();
 await click("The phone setup page is open");expect(button("The certificate is verified").disabled).toBe(true);
 expect(document.body.textContent).toContain("actual certificate");expect(document.body.textContent).toContain("direct transfer");
 await act(async()=>{document.querySelector<HTMLInputElement>(".mobile-setup-check input")!.click();});
 await click("The certificate is verified");await click("The certificate is installed");await click("Trust is turned on");
 await click("The viewer opened without a warning");await click("Create pairing QR");
 expect(cancel).toHaveBeenCalledOnce();expect(pair).toHaveBeenCalledOnce();expect(close).toHaveBeenCalledOnce();
});
test("existing IP origin requires explicit migration understanding before enable",async()=>{
 await render("https://192.168.1.2:8443");await click("Let’s get started");await click("My phone is on the home Wi-Fi");
 expect(button("Enable and show setup code").disabled).toBe(true);expect(enable).not.toHaveBeenCalled();
 await act(async()=>document.querySelector<HTMLInputElement>(".mobile-setup-check input")!.click());
 await click("Enable and show setup code");expect(enable).toHaveBeenCalledOnce();
});
test("native failures keep the guide at setup and never manufacture a successful QR or pairing",async()=>{
 enable.mockRejectedValue("The selected network is unavailable.");
 await render();await click("Let’s get started");await click("My phone is on the home Wi-Fi");await click("Enable and show setup code");
 expect(document.querySelector('[role="alert"]')?.textContent).toContain("unavailable");
 expect(begin).not.toHaveBeenCalled();expect(pair).not.toHaveBeenCalled();expect(document.querySelector("svg")).toBeNull();
});


test("direct-transfer export stays in verification and visible close cancels setup",async()=>{
 await render();await click("Let’s get started");await click("My phone is on the home Wi-Fi");await click("Enable and show setup code");await click("The phone setup page is open");
 await click("Export certificate for direct transfer");expect(exportCertificate).toHaveBeenCalledOnce();expect(button("The certificate is verified").disabled).toBe(true);
 await click("Close guide");expect(cancel).toHaveBeenCalledOnce();expect(close).toHaveBeenCalledOnce();expect(pair).not.toHaveBeenCalled();
});

async function walk(android:boolean){
 await render();
 if(android){await act(async()=>document.querySelector<HTMLButtonElement>('button[aria-label^="Your phone"]')!.click());await act(async()=>document.querySelector<HTMLButtonElement>('[data-value="android"]')!.click());}
 const seen:string[]=[];
 for(let i=0;;i++){
  const header=document.querySelector(".mobile-setup-wizard")!.children[1].textContent!,title=document.querySelector("h3")!.textContent!;
  seen.push(`${title}|${header}`);expect(document.body.textContent).toContain("On the other device you should see:");
  const next=document.querySelector<HTMLButtonElement>(".mobile-setup-actions button:last-child")!;
  if(next.textContent==="Create pairing QR")break;
  const check=document.querySelector<HTMLInputElement>(".mobile-setup-check input");if(check)await act(async()=>check.click());
  await act(async()=>next.click());
 }
 return seen;
}
test("exports the four phase names in the ticket's exact words",()=>{
 expect(SETUP_PHASE_LABEL).toEqual({connect:"Connect your devices",certificate:"Verify the certificate",pair:"Pair your phone",snapshot:"Save your first offline copy"});
});
test("iPhone path names the phase on every step, in the agreed step-to-phase order",async()=>{
 const C=SETUP_PHASE_LABEL.connect,V=SETUP_PHASE_LABEL.certificate,P=SETUP_PHASE_LABEL.pair;
 expect(await walk(false)).toEqual([
  `Take your balances with you|${C} · Step 1 of 9`,`Join the same home network|${C} · Step 2 of 9`,`Enable your local connection|${C} · Step 3 of 9`,`Scan to open phone instructions|${C} · Step 4 of 9`,
  `Download and verify the certificate|${V} · Step 5 of 9`,`Open Profile Downloaded|${V} · Step 6 of 9`,`Turn on browser trust|${V} · Step 7 of 9`,`Return to the secure viewer|${V} · Step 8 of 9`,
  `Pair and approve this phone|${P} · Step 9 of 9`]);
});
test("Android path names the phase on every step, in the agreed step-to-phase order",async()=>{
 const C=SETUP_PHASE_LABEL.connect,V=SETUP_PHASE_LABEL.certificate,P=SETUP_PHASE_LABEL.pair;
 expect(await walk(true)).toEqual([
  `Take your balances with you|${C} · Step 1 of 8`,`Join the same home network|${C} · Step 2 of 8`,`Enable your local connection|${C} · Step 3 of 8`,`Scan to open phone instructions|${C} · Step 4 of 8`,
  `Download and verify the certificate|${V} · Step 5 of 8`,`Find CA certificate installation|${V} · Step 6 of 8`,`Return to the secure viewer|${V} · Step 7 of 8`,
  `Pair and approve this phone|${P} · Step 8 of 8`]);
});
test("an expired setup code shows the existing notice and points at the existing Show a new setup code button",async()=>{
 begin.mockResolvedValue({url:"http://192.168.1.2:9999/setup/public/",expires:1});
 await render();await click("Let’s get started");await click("My phone is on the home Wi-Fi");await click("Enable and show setup code");
 expect(document.querySelector('[role="status"]')?.textContent).toContain("This setup code expired");
 expect(document.body.textContent).toContain("Choose Show a new setup code to continue from this step");expect(button("Show a new setup code")).toBeDefined();
 expect(button("The phone setup page is open").disabled).toBe(true);
});
test("a live setup code does not show the expired-code resume line",async()=>{
 await render();await click("Let’s get started");await click("My phone is on the home Wi-Fi");await click("Enable and show setup code");
 expect(document.body.textContent).not.toContain("Choose Show a new setup code to continue");
});
test("resume guidance names the existing controls for a changed trust identity and a closed guide",async()=>{
 await render();await click("Let’s get started");await click("My phone is on the home Wi-Fi");await click("Enable and show setup code");await click("The phone setup page is open");
 expect(document.body.textContent).toContain("Download and verify the certificate");
 expect(document.body.textContent).toContain("If Vault Spend says it updated how your phone connects, remove the old Vault Spend certificate from your phone’s settings and repeat this step with the certificate shown here");
 expect(document.body.textContent).toContain("If you closed this guide, choose Set up a phone in Settings to open it again from the first step; Back returns to the previous step");
});
test("Back, Next and the help details still work with the phase header",async()=>{
 await render();await click("Let’s get started");expect(document.querySelector("h3")!.textContent).toBe("Join the same home network");
 expect(document.querySelector("details summary")!.textContent).toBe("I need help with this step");
 await click("Back");expect(document.querySelector("h3")!.textContent).toBe("Take your balances with you");expect(button("Back").disabled).toBe(true);
});
