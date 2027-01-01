// UAT-079's large file, imported in full. The checks are in lib/csvImportQa.mjs.
import { runCsvImportQa } from "./lib/csvImportQa.mjs";

await runCsvImportQa(["largeFile"]);
