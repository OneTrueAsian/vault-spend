import { useState } from "react";
import { useAutoCancelDelete } from "../../shared/hooks/useAutoCancelDelete";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import { LAYOUT_PRESETS, LAYOUT_PRESET_LABELS, LAYOUT_PRESET_WIDTHS, type CardDetails, type CardWidths, type LayoutPresetKey, type WidgetId } from "../../shared/lib/dashboardLayout";
import type { useDashboardLayoutCustomization } from "./useDashboardLayoutCustomization";

/** The Layout menu's last entry: turns Customize on or off. Not a layout, so never saved as one. */
const CUSTOMIZE_OPTION = "__customize__";

export function DashboardLayoutToolbar({
  onSetLayout,
  onOpenAddWidget,
  presetKey,
  layout,
}: {
  onSetLayout: (widgets: WidgetId[], widths: CardWidths, details?: CardDetails) => void;
  onOpenAddWidget: () => void;
  /** Which preset the current layout matches (see matchingLayoutPreset). */
  presetKey: string;
  layout: ReturnType<typeof useDashboardLayoutCustomization>;
}) {
  const { customizeMode, setCustomizeMode, customPresets, savingLayout, setSavingLayout, newLayoutName, setNewLayoutName, saveCurrentLayout, deleteCustomLayout } = layout;
  /** The saved layout the Delete button is asking about; any other value (or the layout changing) means no question is open. */
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  useAutoCancelDelete(confirmingDelete, () => setConfirmingDelete(null));
  const savedName = presetKey.startsWith("custom:") ? presetKey.slice("custom:".length) : "";
  const nameTaken = customPresets.some((p) => p.name === newLayoutName.trim());
  return (
    <div className="dashboard-toolbar">
      <MenuSelect
        ariaLabel="Layout"
        showName
        triggerClassName="layout-select-toggle"
        value={presetKey}
        options={[
          ...(Object.keys(LAYOUT_PRESETS) as LayoutPresetKey[]).map((key) => ({ value: key, label: LAYOUT_PRESET_LABELS[key] })),
          ...customPresets.map((p) => ({ value: `custom:${p.name}`, label: p.name })),
          ...(presetKey === "custom" ? [{ value: "custom", label: "Custom (unsaved)", disabled: true }] : []),
          { value: CUSTOMIZE_OPTION, label: customizeMode ? "Done customizing" : "Customize" },
        ]}
        onChange={(value) => {
          // Customize is an action, not a layout: it never changes the arrangement.
          if (value === CUSTOMIZE_OPTION) {
            setCustomizeMode((v) => !v);
          } else if (value.startsWith("custom:")) {
            const found = customPresets.find((p) => p.name === value.slice("custom:".length));
            if (found && found.details) onSetLayout([...found.widgets], { ...found.widths }, { ...found.details });
            else if (found) onSetLayout([...found.widgets], { ...found.widths });
          } else {
            onSetLayout([...LAYOUT_PRESETS[value as LayoutPresetKey]], { ...LAYOUT_PRESET_WIDTHS[value as LayoutPresetKey] });
          }
        }}
      />
      {presetKey === "custom" &&
        (savingLayout ? (
          <form
            className="saved-filter-form"
            onSubmit={(e) => {
              e.preventDefault();
              saveCurrentLayout();
            }}
          >
            <input
              autoFocus
              value={newLayoutName}
              onChange={(e) => setNewLayoutName(e.target.value)}
              placeholder='e.g. "Weekly check-in"'
            />
            <button type="submit" className="btn-sm" disabled={!newLayoutName.trim()}>
              {nameTaken ? "Replace" : "Save"}
            </button>
            <button
              type="button"
              className="modal-secondary btn-sm"
              onClick={() => {
                setSavingLayout(false);
                setNewLayoutName("");
              }}
            >
              Cancel
            </button>
            {/* VS-68: what the greyed-out Save is waiting for. */}
            {!newLayoutName.trim() && <small className="field-problem" role="status" data-layout-name-missing>Enter a name for this layout.</small>}
            {nameTaken && <small className="field-problem" role="status" data-layout-name-taken>A saved layout is already called "{newLayoutName.trim()}". Saving will replace it.</small>}
          </form>
        ) : (
          <button type="button" className="modal-secondary btn-sm" onClick={() => setSavingLayout(true)}>
            + Save as
          </button>
        ))}
      {presetKey.startsWith("custom:") &&
        (confirmingDelete === savedName ? (
          <span className="saved-filter-form" data-delete-layout-confirm>
            <span className="modal-message-secondary">Delete "{savedName}"? This can't be undone.</span>
            <button type="button" className="modal-secondary btn-sm" onClick={() => setConfirmingDelete(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-danger btn-sm"
              onClick={() => {
                setConfirmingDelete(null);
                deleteCustomLayout(savedName);
              }}
            >
              Delete
            </button>
          </span>
        ) : (
          <button type="button" className="modal-secondary btn-sm" title="Delete this saved layout" onClick={() => setConfirmingDelete(savedName)}>
            Delete
          </button>
        ))}
      {customizeMode && (
        <>
          <button type="button" className="modal-secondary btn-sm" onClick={onOpenAddWidget}>
            + Add widget
          </button>
          {/* Only while customizing: a visible way out (the Layout menu's "Done customizing" too). */}
          <button type="button" className="btn-sm" data-customize-done onClick={() => setCustomizeMode(false)}>
            Done
          </button>
        </>
      )}
    </div>
  );
}
