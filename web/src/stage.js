// What is switched on and off, release by release.
// BUILD: not in the build for anyone. SIGNED_IN: not yet available to signed-in members (practice keeps the demo's behaviour).
// Release 2A switches on the card scan and "how you met". Photos (selfie) arrive in 2B; the picker and the file in 2C.
export const BUILD = { scan: true, meetings: true, selfie: false, importFile: false, picker: false, voice: false }
export const SIGNED_IN = { discover: false, projects: false, saved: false, exportData: false, deleteAccount: false }
