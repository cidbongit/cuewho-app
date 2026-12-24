// What is switched on and off, release by release.
// BUILD: not in the build for anyone. SIGNED_IN: not yet available to signed-in members (practice keeps the demo's behaviour).
// Release 2A switched on the card scan and "how you met". Release 2B adds photos (the selfie and the kept card picture)
// for a signed-in account that has photos switched on; the picker and the file arrive in 2C.
export const BUILD = { scan: true, meetings: true, selfie: true, importFile: false, picker: false, voice: false }
export const SIGNED_IN = { discover: false, projects: false, saved: false, exportData: false, deleteAccount: false }
