// What is switched on and off, release by release.
// BUILD: not in the build for anyone. SIGNED_IN: not yet available to signed-in members (practice keeps the demo's behaviour).
// Release 2A switched on the card scan and "how you met". Release 2B adds photos (the selfie and the kept card picture)
// for a signed-in account that has photos switched on. Release 2C switches on the phone contact picker and the
// connections file, for signed-in members (practice has neither).
export const BUILD = { scan: true, meetings: true, selfie: true, importFile: true, picker: true, voice: false }
export const SIGNED_IN = { discover: false, projects: false, saved: false, exportData: false, deleteAccount: false }
