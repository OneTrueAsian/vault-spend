import "./Transactions.css";
import { useState } from "react";
import type * as React from "react";

import { CategoryFilterDropdown } from "./CategoryFilterDropdown";

import { AccountFilterDropdown, type AccountFilterValue } from "./AccountFilterDropdown";
import { MemberFilterDropdown, type MemberFilterValue } from "./MemberFilterDropdown";
import { MoreFiltersPopover } from "./MoreFiltersPopover";
import { useKeepOpenWhileFocused } from "./useKeepOpenWhileFocused";

import type { Account, FamilyMember } from "../../shared/lib/types";

interface TransactionFilterBarProps {
  /** Narrow window (VS-158): Search stays; the other filters fold behind one Filters button. */
  narrow?: boolean;
  searchText: string;
  setSearchText: React.Dispatch<React.SetStateAction<string>>;
  categoryFilterOptions: { value: string; label: string; }[];
  filterCategory: string;
  setFilterCategory: React.Dispatch<React.SetStateAction<string>>;
  accounts: Account[];
  filterAccountIds: AccountFilterValue;
  setFilterAccountIds: React.Dispatch<React.SetStateAction<AccountFilterValue>>;
  familyMembers: FamilyMember[];
  filterMemberIds: MemberFilterValue;
  setFilterMemberIds: React.Dispatch<React.SetStateAction<MemberFilterValue>>;
  filterFrom: string;
  setFilterFrom: React.Dispatch<React.SetStateAction<string>>;
  filterTo: string;
  setFilterTo: React.Dispatch<React.SetStateAction<string>>;
  filterTag: string;
  allTags: string[];
  setFilterTag: React.Dispatch<React.SetStateAction<string>>;
  onlyWithReceipts?: boolean;
  /** Absent where receipts aren't offered (a phone). */
  setOnlyWithReceipts?: (v: boolean) => void;
}

export function TransactionFilterBar({
  narrow = false,
  searchText,
  setSearchText,
  categoryFilterOptions,
  filterCategory,
  setFilterCategory,
  accounts,
  filterAccountIds,
  setFilterAccountIds,
  familyMembers,
  filterMemberIds,
  setFilterMemberIds,
  filterFrom,
  setFilterFrom,
  filterTo,
  setFilterTo,
  filterTag,
  allTags,
  setFilterTag,
  onlyWithReceipts = false,
  setOnlyWithReceipts,
}: TransactionFilterBarProps) {
  const [open, setOpen] = useState(false);
  const keepOpen = useKeepOpenWhileFocused();
  const applied = [
    filterCategory !== "all",
    filterAccountIds !== "all",
    filterMemberIds !== "all",
    filterFrom !== "",
    filterTo !== "",
    filterTag !== "all",
    onlyWithReceipts,
  ].filter(Boolean).length;
  return (
    <div className="ledger-filters">
      <input
        type="search"
        placeholder="Search description…"
        aria-label="Search description"
        value={searchText}
        onChange={(e) => setSearchText(e.target.value)}
      />
      {narrow && (
        <button
          type="button"
          className="account-filter-toggle"
          aria-expanded={open || keepOpen.focused()}
          aria-controls="ledger-filters-group"
          onClick={() => setOpen((v) => !v)}
        >
          {applied > 0 ? `Filters (${applied} applied)` : "Filters"}
          <span className="account-filter-caret">▾</span>
        </button>
      )}
      {/* The same elements in both layouts, only hidden when narrow and closed, so a width change keeps their state and focus. */}
      <div className="ledger-filters-group" id="ledger-filters-group" hidden={narrow && !open && !keepOpen.focused()} {...keepOpen.props}>
      <CategoryFilterDropdown options={categoryFilterOptions} value={filterCategory} onChange={setFilterCategory} />
      <AccountFilterDropdown accounts={accounts} value={filterAccountIds} onChange={setFilterAccountIds} />
      <MemberFilterDropdown members={familyMembers} value={filterMemberIds} onChange={setFilterMemberIds} />
      <MoreFiltersPopover
        filterFrom={filterFrom}
        onSetFrom={setFilterFrom}
        filterTo={filterTo}
        onSetTo={setFilterTo}
        filterTag={filterTag}
        allTags={allTags}
        onSetTag={setFilterTag}
        onlyWithReceipts={onlyWithReceipts}
        onSetOnlyWithReceipts={setOnlyWithReceipts}
      />
      </div>
    </div>
  );
}
