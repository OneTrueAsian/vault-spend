// UAT-068 (separate money-out / money-in columns), UAT-069 (blank and repeated headings, plain-language validation) and UAT-079's files with rows that
// cannot be read (bad date or amount, Unicode QIF field codes, nothing readable, empty, byte-order-mark). The checks are in lib/csvImportQa.mjs.
import { runCsvImportQa } from "./lib/csvImportQa.mjs";

await runCsvImportQa(["splitColumns", "headings", "unreadableRows"]);
