/** The four phone setup stages, in the words every screen uses (VS-163). The phone's certificate page
 * (src-tauri/src/mobile/setup/guide.js) repeats the first two; its test keeps them the same. */
export type SetupPhase="connect"|"certificate"|"pair"|"snapshot";
export const SETUP_PHASE_LABEL:Record<SetupPhase,string>={connect:"Connect your devices",certificate:"Verify the certificate",pair:"Pair your phone",snapshot:"Save your first offline copy"};
