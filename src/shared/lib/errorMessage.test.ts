// Errors reach people through one formatter (2026-10-02 QA, M7). Backend messages written for people
// pass through unchanged; internal ones (database constraints, file system errors, status codes) are
// put into plain words instead of being shown as is.
import { describe, expect, it } from "vitest";
import { ERROR_DETAIL_SEPARATOR, errorMessage, errorMessageWithDetail, splitErrorDetail, withRecovery } from "./errorMessage";

describe("errorMessage", () => {
  it("passes a message written for people through unchanged", () => {
    expect(errorMessage('You already have an account called "Car Loan". Choose a different name.')).toBe(
      'You already have an account called "Car Loan". Choose a different name.',
    );
    expect(errorMessage(new Error("Enter an amount like 12.34."))).toBe("Enter an amount like 12.34.");
  });

  it("drops the internal status code in front of a message", () => {
    expect(errorMessage("PROFILE_LOCKED: This profile is locked. Unlock it to continue.")).toBe("This profile is locked. Unlock it to continue.");
    expect(errorMessage("NO_PROFILE_OPEN: No profile is open.")).toBe("No profile is open.");
  });

  it("puts database errors into plain words", () => {
    expect(errorMessage("UNIQUE constraint failed: categories.name")).toBe("That name is already in use. Choose a different one.");
    expect(errorMessage("FOREIGN KEY constraint failed")).toBe("Something else still uses this, so it can't be changed that way.");
    expect(errorMessage("database is locked")).toBe("Vault Spend is busy saving. Try again in a moment.");
  });

  it("puts file errors into plain words", () => {
    expect(errorMessage("The system cannot find the file specified. (os error 2)")).toBe("That file couldn't be found. It may have been moved or deleted.");
    expect(errorMessage("Access is denied. (os error 5)")).toBe(
      "Vault Spend wasn't allowed to use that file. Check that it isn't open in another program.",
    );
  });

  it("handles things that aren't strings or errors", () => {
    expect(errorMessage(undefined)).toBe("Something went wrong. Try again.");
    expect(errorMessage({ message: "Enter a name." })).toBe("Enter a name.");
  });
});

// VS-71: a backup, restore, key-file or update failure carries its technical cause after the plain words. Every
// screen shows only the plain words; the status line and the update banner offer the cause under Details.
describe("errors with a technical detail", () => {
  const failed = `The backup wasn't saved. Try again.${ERROR_DETAIL_SEPARATOR}couldn't write the backup: Access is denied. (os error 5)`;

  it("matches the backend's separator", () => {
    expect(ERROR_DETAIL_SEPARATOR).toBe("\n\u001f");
  });

  it("shows only the plain words by default, without reading the detail as the problem", () => {
    expect(errorMessage(failed)).toBe("The backup wasn't saved. Try again.");
    expect(errorMessage(new Error(failed))).toBe("The backup wasn't saved. Try again.");
  });

  it("keeps the detail when asked, after the plain words", () => {
    expect(errorMessageWithDetail(failed)).toBe(failed);
    expect(errorMessageWithDetail({ message: "Enter a name." })).toBe("Enter a name.");
  });

  it("splits a message into the plain words and the detail", () => {
    expect(splitErrorDetail(failed)).toEqual({ message: "The backup wasn't saved. Try again.", detail: "couldn't write the backup: Access is denied. (os error 5)" });
    expect(splitErrorDetail("Backup created.")).toEqual({ message: "Backup created.", detail: null });
  });
});

describe("withRecovery", () => {
  it("adds the next step after the plain words and keeps the technical cause after it", () => {
    const text = `Disk full.${ERROR_DETAIL_SEPARATOR}os error 112`;
    expect(withRecovery(text, "Choose another place and try again.")).toBe(`Disk full. Choose another place and try again.${ERROR_DETAIL_SEPARATOR}os error 112`);
  });
  it("still adds a next step when \"check\" is only a noun in the plain words", () => {
    const text = `the copy failed its integrity check${ERROR_DETAIL_SEPARATOR}(row 3 missing)`;
    expect(withRecovery(text, "Your current data wasn't changed. Choose another location and try again.")).toBe(`the copy failed its integrity check Your current data wasn't changed. Choose another location and try again.${ERROR_DETAIL_SEPARATOR}(row 3 missing)`);
  });
  it("leaves a message that already says what to do", () => {
    expect(withRecovery("Nothing was exported. Try again.", "Choose another place and try again.")).toBe("Nothing was exported. Try again.");
    expect(withRecovery("Pick an empty folder.", "Pick another folder and try again.")).toBe("Pick an empty folder.");
    expect(withRecovery("Vault Spend wasn't allowed to use that file. Check that it isn't open in another program.", "Try again.")).toBe("Vault Spend wasn't allowed to use that file. Check that it isn't open in another program.");
  });
});
