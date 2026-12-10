import { cardAttr, SettingStar } from "../../shared/ui/SettingStar";
import { isPhone } from "../../shared/lib/isPhone";
import { usePhoneCopy } from "../../shared/lib/usePhoneCopy";
import { MoreInfo } from "../../shared/ui/MoreInfo";
import { type Backup } from "../../shared/lib/types";
import { useCardFeedback, Feedback } from "../../shared/ui/CardFeedback";
import { CopyablePath } from "../../shared/ui/CopyablePath";
import { BackupsBlock } from "../backups/BackupsBlock";

/** Where the data lives — the first card of Settings' Data group. */
export function DataFileBlock({
  dataFileLocation,
  onRelocateDataFile,
  onExportDatabase,
  onUseExistingDataFile,
  isProtected = false,
}: {
  dataFileLocation: string | null;
  onRelocateDataFile: () => void;
  onExportDatabase: () => void;
  onUseExistingDataFile: () => void;
  isProtected?: boolean;
}) {
  const feedback = useCardFeedback("data-file");
  return (
    <div className="card" data-data-file {...cardAttr("data-file")}>
      <div className="card-head">
        <h2 className="reports-section-title">Data file</h2>
        <SettingStar id="data-file" />
      </div>
      <p className="modal-message-secondary">{isPhone() ? "Everything you enter is saved on this phone." : "Everything you enter is saved in this file."}</p>
      {!isPhone() && <CopyablePath path={dataFileLocation} />}
      {!isPhone() && (
        <div className="settings-action">
          <button type="button" className="modal-secondary" onClick={() => { feedback.begin(); onRelocateDataFile(); }}>
            Move data file
          </button>
          <p className="modal-message-secondary">
            Changes where your data is kept. Switches to a copy of your data in an empty folder you choose, as the same profile. Your old file is left where it is, untouched, but is no longer used.{" "}
            <MoreInfo>Backups you've already made stay beside the old file, so they no longer appear under Restore. New backups are saved beside the new file.</MoreInfo>
          </p>
        </div>
      )}
      <div className="settings-action">
        <button type="button" className="modal-secondary" onClick={() => { feedback.begin(); onExportDatabase(); }}>
          Export a copy
        </button>
        <p className="modal-message-secondary">
          Keep a copy or take your data elsewhere. This saves a full copy of your data to a file you choose. It doesn't change the file Vault Spend is using now.
          {isProtected && " Because this profile has a password, the copy is a protected package that still needs your password to open."}{" "}
          <MoreInfo>Good for a backup on another drive, or to bring your data to another computer.</MoreInfo>
        </p>
      </div>
      {!isPhone() && (
        <div className="settings-action">
          <button type="button" className="modal-secondary" onClick={() => { feedback.begin(); onUseExistingDataFile(); }}>
            Use existing file
          </button>
          <p className="modal-message-secondary">
            Opens a data file you already have. Opens as a new profile next to your current one.{" "}
            <MoreInfo>
              Use it when moving to a new computer, upgrading from an older version that used a different file name, or
              switching back to a file you exported earlier. The file is checked for real account and transaction data
              before it is used. It does the same as Settings → Profiles &amp; security → Profiles → Use existing file.
            </MoreInfo>
          </p>
        </div>
      )}
      <Feedback text={feedback.text} kind={feedback.kind} />
    </div>
  );
}

/** Settings' Data group: one card per task, rather than one large card with sub-headings. */
export function DataSection({
  dataFileLocation,
  onRelocateDataFile,
  onExportDatabase,
  onUseExistingDataFile,
  backups,
  onCreateBackupNow,
  onRestoreBackup,
  copyDir,
  onSetCopyDir,
  onBrowseCopyDir,
  onDownloadSetupTemplate,
  onImportSetupData,
  isProtected,
}: {
  dataFileLocation: string | null;
  onRelocateDataFile: () => void;
  onExportDatabase: () => void;
  onUseExistingDataFile: () => void;
  backups: Backup[];
  onCreateBackupNow: () => void;
  onRestoreBackup: (filename: string, password?: string) => void | Promise<void>;
  copyDir: string | null;
  onSetCopyDir: (dir: string | null) => void;
  onBrowseCopyDir: () => void;
  onDownloadSetupTemplate: () => void;
  onImportSetupData: () => void;
  isProtected: boolean;
}) {
  // Exporting and backups belong to the computer; a setup file can be brought in here too.
  if (usePhoneCopy()) return <SetupDataBlock onImportSetupData={onImportSetupData} />;
  return (
    <>
      <DataFileBlock
        dataFileLocation={dataFileLocation}
        onRelocateDataFile={onRelocateDataFile}
        onExportDatabase={onExportDatabase}
        onUseExistingDataFile={onUseExistingDataFile}
        isProtected={isProtected}
      />
      <BackupsBlock
        backups={backups}
        onCreateBackupNow={onCreateBackupNow}
        onRestoreBackup={onRestoreBackup}
        isProtected={isProtected}
        copyDir={copyDir}
        onSetCopyDir={onSetCopyDir}
        onBrowseCopyDir={onBrowseCopyDir}
      />
      <SetupDataBlock onDownloadSetupTemplate={onDownloadSetupTemplate} onImportSetupData={onImportSetupData} />
    </>
  );
}

/** Bulk setup: fill in a spreadsheet template with accounts, categories,
 * budgets, goals and holdings, then import it — moved here from Reports, which
 * is now only for reading your numbers. The third block of the "Data" section. */
function SetupDataBlock({
  onDownloadSetupTemplate,
  onImportSetupData,
}: {
  /** Left out where the template can't be saved. */
  onDownloadSetupTemplate?: () => void;
  onImportSetupData: () => void;
}) {
  const feedback = useCardFeedback("setup-data");
  return (
    <div className="card" data-setup-data {...cardAttr("setup-data")}>
      <div className="card-head">
        <h2 className="reports-section-title">Setup data</h2>
        <SettingStar id="setup-data" />
      </div>
      <p className="modal-message-secondary">
        {onDownloadSetupTemplate
          ? "Setting up from scratch? Download the template, fill in your accounts, categories, budgets, goals and holdings, then import it in one go."
          : "Import a filled-in setup template: accounts, categories, budgets, goals and holdings in one go. You can download a blank template on your computer."}
      </p>
      <div className="settings-actions">
        {onDownloadSetupTemplate && <button type="button" className="modal-secondary" onClick={() => { feedback.begin(); onDownloadSetupTemplate(); }}>
          Download setup template
        </button>}
        <button type="button" onClick={() => { feedback.begin(); onImportSetupData(); }}>
          Import setup data
        </button>
      </div>
      <Feedback text={feedback.text} kind={feedback.kind} />
    </div>
  );
}
