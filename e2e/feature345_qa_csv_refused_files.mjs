// UAT-079's files the reader refuses: Latin-1, and rows of different widths. The checks are in lib/csvImportQa.mjs.
import { runCsvImportQa } from "./lib/csvImportQa.mjs";

await runCsvImportQa(["refusals"]);
