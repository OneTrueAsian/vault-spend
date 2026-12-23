import {expect,it} from "vitest";
import {rolloverMessage,contributionMessage,maintenanceNotes} from "./maintenanceMessages";
it("names the one rolled-forward account without a placeholder plural",()=>{
 expect(rolloverMessage(["QA Checking"])).toBe("Rolled forward this month's starting balance for 1 account: QA Checking.");
});
it("retains both affected account names with a real plural",()=>{
 expect(rolloverMessage(["QA Checking","QA Savings"])).toBe("Rolled forward this month's starting balance for 2 accounts: QA Checking, QA Savings.");
});
it("names one automatically funded bucket",()=>{
 expect(contributionMessage(["QA Car"])).toBe("Added this month's automatic contribution for 1 bucket: QA Car.");
});
it("names both automatically funded buckets",()=>{
 expect(contributionMessage(["QA Car","QA Trip"])).toBe("Added this month's automatic contribution for 2 buckets: QA Car, QA Trip.");
});

it("a restart after a sync repeats no month-start notes, only what failed", () => {
  const summary = {
    rolled: [{ account_id: 1, account_name: "Checking", new_balance: "0" }],
    contributions: [{ bucket_id: 1, bucket_name: "Car", amount: "50" }],
    warnings: ["This month's balances weren't rolled forward."],
  };
  expect(maintenanceNotes(summary, false).map((note) => note.kind)).toEqual(["success", "success", "error"]);
  expect(maintenanceNotes(summary, true)).toEqual([{ message: summary.warnings[0], kind: "error" }]);
});
