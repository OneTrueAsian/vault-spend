import type { CSSProperties } from "react";

/** The figures grid every Reports card shares. Each column is at least this wide, so in a narrow card (or a theme with
 * larger type) the grid drops to fewer columns rather than squeezing an amount onto two lines. Set inline so it wins over the
 * theme's own `.card > .stats` column rule. */
export const STATS_GRID_STYLE: CSSProperties = { gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))" };
