import { useId, useState, type ReactNode } from "react";
import "./ChartValues.css";

/** Wraps a chart's existing screen-reader table and lets anyone reveal it (VS-160). Closed, the wrapper is
 * `sr-only`, exactly as before; open, the same table nodes become a visible, scrollable region, so nothing is read
 * twice. The button and its optional `label` suffix carry no figures. Amounts in the table are plain `$` text, so Hide
 * amounts masks them. Children may be a function of whether the values are showing, for controls (such as a row's
 * Details button) that must not be tabbable while hidden. */
export function ChartValues({ children, label, onOpenChange }: { children: ReactNode | ((open: boolean) => ReactNode); label?: string; /** Called after each toggle with the new state. */ onOpenChange?: (open: boolean) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="chart-values-toggle" aria-expanded={open} aria-controls={id} onClick={() => { setOpen(!open); onOpenChange?.(!open); }}>
        {open ? "Hide values" : "Show values"}
        {label && <span className="sr-only"> {label}</span>}
      </button>
      <div id={id} className={open ? "chart-values" : "sr-only"}>
        {typeof children === "function" ? children(open) : children}
      </div>
    </>
  );
}
