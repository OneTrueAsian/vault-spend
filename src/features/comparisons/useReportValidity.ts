import { useEffect, useRef } from "react";

/** Tells a parent form whether this field currently holds usable text, so its Save can wait. The field
 * reports itself valid again when it goes away, so a reset or removal never leaves Save blocked. */
export function useReportValidity(valid: boolean, report?: (valid: boolean) => void) {
  const latest = useRef(report);
  useEffect(() => {
    latest.current = report;
  });
  useEffect(() => {
    latest.current?.(valid);
  }, [valid]);
  useEffect(
    () => () => {
      latest.current?.(true);
    },
    [],
  );
}
