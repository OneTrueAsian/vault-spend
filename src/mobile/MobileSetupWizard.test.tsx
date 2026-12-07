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

const SEE:Record<string,string>={
 "Take your balances with you":"nothing yet. This first step is only on this computer.",
 "Join the same home network":"this guide on your computer, with Vault Spend open and awake.",
 "Enable your local connection":"nothing yet. Keep your phone on the home Wi-Fi.",
 "Scan to open phone instructions":"a square setup code on this computer that your phone camera scans, with a countdown until it expires.",
 "Download and verify the certificate":"the certificate fingerprint on this computer. Compare it with the fingerprint of the certificate on your phone before you install.",
 "Open Profile Downloaded":"this guide on your computer, waiting for you to confirm the certificate is installed.",
 "Find CA certificate installation":"this guide on your computer, waiting for you to confirm the certificate is installed.",
 "Turn on browser trust":"this guide on your computer, waiting for you to confirm trust is turned on.",
 "Return to the secure viewer":"the viewer address on this computer, if one is listed in this step.",
 "Pair and approve this phone":"the secure viewer open on your phone, where you request access after scanning the pairing code."};
const TRUST="If the Vault Spend Settings page said it updated how your phone connects, return to this step: first remove any older Vault Spend certificate in your phone’s Settings, then download, verify and install the one shown here.";
const CLOSED="Closed this guide? Open Settings → Data → Mobile snapshots and choose Set up a phone to start again from step 1.";
async function pickAndroid(){await act(async()=>document.querySelector<HTMLButtonElement>('button[aria-label^="Your phone"]')!.click());await act(async()=>document.querySelector<HTMLButtonElement>('[data-value="android"]')!.click());}
async function nextStep(){
 const next=document.querySelector<HTMLButtonElement>(".mobile-setup-actions button:last-child")!;
 const check=document.querySelector<HTMLInputElement>(".mobile-setup-check input");if(check)await act(async()=>check.click());
 await act(async()=>next.click());
}
async function walk(android:boolean){
 await render();if(android)await pickAndroid();
 const seen:string[]=[];
 for(let i=0;;i++){
  const header=document.querySelector(".mobile-setup-wizard")!.children[1].textContent!,title=document.querySelector("h3")!.textContent!;
  seen.push(`${title}|${header}`);
  const wizard=document.querySelector(".mobile-setup-wizard")!,details=wizard.querySelector("details")!,see=[...wizard.querySelectorAll("p")].find(p=>p.textContent!.startsWith("On the other device you should see:"))!;
  expect(see.textContent).toBe(`On the other device you should see: ${SEE[title]}`);
  expect(wizard.textContent!.includes(TRUST)).toBe(title==="Download and verify the certificate");
  expect(wizard.textContent!.includes(CLOSED)).toBe(i>0);
  if(i>0){const line=[...details.querySelectorAll("p")].find(p=>p.textContent===CLOSED);expect(line).toBeDefined();expect(details.querySelector("p")!.textContent).not.toBe(CLOSED);}
  if(document.querySelector<HTMLButtonElement>(".mobile-setup-actions button:last-child")!.textContent==="Create pairing QR")break;
  await nextStep();
 }
 return seen;
}
test("exports the four phase names in the ticket's exact words",()=>{
 expect(SETUP_PHASE_LABEL).toEqual({connect:"Connect your devices",certificate:"Verify the certificate",pair:"Pair your phone",snapshot:"Save your first offline copy"});
});
test("iPhone path names the phase, the next hand-off and the recovery lines on every step",async()=>{
 const C=SETUP_PHASE_LABEL.connect,V=SETUP_PHASE_LABEL.certificate,P=SETUP_PHASE_LABEL.pair;
 expect(await walk(false)).toEqual([
  `Take your balances with you|${C} · Step 1 of 9`,`Join the same home network|${C} · Step 2 of 9`,`Enable your local connection|${C} · Step 3 of 9`,`Scan to open phone instructions|${C} · Step 4 of 9`,
  `Download and verify the certificate|${V} · Step 5 of 9`,`Open Profile Downloaded|${V} · Step 6 of 9`,`Turn on browser trust|${V} · Step 7 of 9`,`Return to the secure viewer|${V} · Step 8 of 9`,
  `Pair and approve this phone|${P} · Step 9 of 9`]);
});
test("Android path names the phase, the next hand-off and the recovery lines on every step",async()=>{
 const C=SETUP_PHASE_LABEL.connect,V=SETUP_PHASE_LABEL.certificate,P=SETUP_PHASE_LABEL.pair;
 expect(await walk(true)).toEqual([
  `Take your balances with you|${C} · Step 1 of 8`,`Join the same home network|${C} · Step 2 of 8`,`Enable your local connection|${C} · Step 3 of 8`,`Scan to open phone instructions|${C} · Step 4 of 8`,
  `Download and verify the certificate|${V} · Step 5 of 8`,`Find CA certificate installation|${V} · Step 6 of 8`,`Return to the secure viewer|${V} · Step 7 of 8`,
  `Pair and approve this phone|${P} · Step 8 of 8`]);
});
test("the viewer step renders without an address or an error when there is no origin",async()=>{
 await render(null);
 while(document.querySelector("h3")!.textContent!=="Return to the secure viewer")await nextStep();
 expect(document.querySelector(".mobile-desktop-code")).toBeNull();expect(document.body.textContent).not.toContain("/mobile/");
 expect(document.body.textContent).toContain(`On the other device you should see: ${SEE["Return to the secure viewer"]}`);expect(document.querySelector('[role="alert"]')).toBeNull();
});
test("an expired setup code keeps the existing notice and offers the Show a new setup code button",async()=>{
 begin.mockResolvedValue({url:"http://192.168.1.2:9999/setup/public/",expires:1});
 await render();await click("Let’s get started");await click("My phone is on the home Wi-Fi");await click("Enable and show setup code");
 expect(document.querySelector('[role="status"]')?.textContent).toBe("This setup code expired. Show a new one to continue.");
 expect(button("Show a new setup code")).toBeDefined();expect(document.body.textContent).not.toContain("Choose Show a new setup code");
 expect(button("The phone setup page is open").disabled).toBe(true);
});
test("Back, Next and the help details still work with the phase header",async()=>{
 await render();await click("Let’s get started");expect(document.querySelector("h3")!.textContent).toBe("Join the same home network");
 expect(document.querySelector("details summary")!.textContent).toBe("I need help with this step");
 await click("Back");expect(document.querySelector("h3")!.textContent).toBe("Take your balances with you");expect(button("Back").disabled).toBe(true);
});
