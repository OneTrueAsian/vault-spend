// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useTransactionBulkActions } from "./useTransactionBulkActions";
const invoke=vi.hoisted(()=>vi.fn());
vi.mock("@tauri-apps/api/core",()=>({invoke}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,owner:ReturnType<typeof useTransactionBulkActions>;
const call=vi.fn(),refresh=vi.fn(),onStatus=vi.fn();
beforeEach(()=>{host=document.createElement("div");document.body.append(host);root=createRoot(host);vi.resetAllMocks();refresh.mockResolvedValue(undefined);});
afterEach(()=>{act(()=>root.unmount());host.remove();});
function mount(ids:number[]) {
 const p={data:{call,refresh,refreshRows:vi.fn(),setTransactions:vi.fn(),snapshot:{transactions:[]}},list:{selectedIds:new Set(ids),setSelectedIds:vi.fn()},onStatus,onBusy:vi.fn(),askNewCategory:vi.fn(),refreshRecurring:vi.fn()} as unknown as Parameters<typeof useTransactionBulkActions>[0];
 function Probe(){owner=useTransactionBulkActions(p);return null;}
 act(()=>root.render(<Probe/>));
}
it.each([0,1,2])("delete/undo reports the actual affected count in plain language (%i)",async count=>{
 const ids=Array.from({length:count},(_,i)=>i+1);mount([1,2,3]);call.mockResolvedValueOnce(ids);
 await act(async()=>owner.handleBulkDelete());
 expect(owner.undoToast?.text).toBe(`Deleted ${count} transaction${count===1?"":"s"}.`);
 call.mockResolvedValueOnce(null);await act(async()=>owner.handleUndoBulkDelete());
 expect(onStatus).toHaveBeenLastCalledWith(`Restored ${count} transaction${count===1?"":"s"}.`,"success");
 expect(call).toHaveBeenLastCalledWith("restore_transactions",{ids});
});
it("a failed deletion offers no invented undo and retains the real error",async()=>{
 mount([1]);call.mockRejectedValueOnce(new Error("Not saved"));await act(async()=>owner.handleBulkDelete());
 expect(owner.undoToast).toBeNull();expect(onStatus).toHaveBeenCalledWith("Not saved");
});
it.each([0,1,2])("undo alone reports the actual restored count without placeholder plurals (%i)",async count=>{
 const ids=Array.from({length:count},(_,i)=>i+1);mount([]);act(()=>owner.setUndoToast({text:"Earlier deletion",ids}));call.mockResolvedValueOnce(null);
 await act(async()=>owner.handleUndoBulkDelete());expect(onStatus).toHaveBeenLastCalledWith(`Restored ${count} transaction${count===1?"":"s"}.`,"success");
});
it("bulk exclude says transfers were skipped only when fewer rows changed and a transfer was selected",async()=>{
 const rows=[{id:1,category:"Food",transfer_counterpart_id:null},{id:2,category:"Food",transfer_counterpart_id:null},{id:3,category:"Transfer",transfer_counterpart_id:null}];
 const p={data:{call,refresh,refreshRows:vi.fn(),setTransactions:vi.fn(),snapshot:{transactions:rows}},list:{selectedIds:new Set([1,2,3]),setSelectedIds:vi.fn()},onStatus,onBusy:vi.fn(),askNewCategory:vi.fn(),refreshRecurring:vi.fn()} as unknown as Parameters<typeof useTransactionBulkActions>[0];
 function Probe(){owner=useTransactionBulkActions(p);return null;}
 act(()=>root.render(<Probe/>));
 call.mockResolvedValueOnce(2);
 await act(async()=>owner.handleBulkSetExcludedFromBudget(true));
 expect(call).toHaveBeenLastCalledWith("set_transactions_excluded_from_budget",{ids:[1,2,3],excluded:true});
 expect(onStatus).toHaveBeenLastCalledWith("Transfers are already left out of your budget, so they were skipped.","info");
});
it("bulk include does not mention transfers when none were selected",async()=>{
 mount([1,2,3]);call.mockResolvedValueOnce(1);onStatus.mockClear();
 await act(async()=>owner.handleBulkSetExcludedFromBudget(false));
 expect(onStatus).not.toHaveBeenCalled();
});
it("on a phone that sends changes, categorizing says the computer will do it",async()=>{
 const agent=vi.spyOn(navigator,"userAgent","get").mockReturnValue("iPhone");invoke.mockResolvedValue(true);
 mount([]);call.mockResolvedValueOnce([]);await act(async()=>owner.handleRecategorize());
 expect(invoke).toHaveBeenCalledWith("phone_records_changes");
 expect(onStatus).toHaveBeenLastCalledWith("Your computer will categorize these when you sync.","info");
 agent.mockRestore();
});
const create=(paths:string[])=>act(async()=>owner.handleCreateManualTransaction(1,"2026-12-30","Coffee","-4.00",null,null,null,paths));
it("attaches the chosen receipts to the new transaction before the list is read again",async()=>{
 mount([]);call.mockImplementation(async(command:string)=>command==="create_manual_transaction"?41:command==="list_auto_linked_transfers"?[]:{});
 await create(["/a/one.png","/a/two.pdf"]);
 expect(call.mock.calls.filter(c=>c[0]==="add_receipt").map(c=>c[1])).toEqual([{transactionId:41,path:"/a/one.png"},{transactionId:41,path:"/a/two.pdf"}]);
 expect(call.mock.invocationCallOrder[2]).toBeLessThan(refresh.mock.invocationCallOrder[0]);
 expect(onStatus).toHaveBeenLastCalledWith('Added "Coffee".',"success");
});
it("keeps the transaction and says which receipt could not be attached",async()=>{
 mount([]);call.mockImplementation(async(command:string,args:{path?:string})=>{
  if(command==="create_manual_transaction")return 41;
  if(command==="list_auto_linked_transfers")return [];
  if(args.path==="/a/big.pdf")throw "That file is over 10 MB.";
  return {};
 });
 await create(["/a/big.pdf","/a/two.pdf"]);
 expect(call.mock.calls.filter(c=>c[0]==="create_manual_transaction")).toHaveLength(1);
 expect(call.mock.calls.filter(c=>c[0]==="add_receipt")).toHaveLength(2);
 expect(refresh).toHaveBeenCalled();
 expect(onStatus).toHaveBeenLastCalledWith('Added "Coffee", but big.pdf was not attached: That file is over 10 MB. Receipts can be added later from the transaction’s ⋯ menu.');
});
