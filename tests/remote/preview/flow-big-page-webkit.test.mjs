// @area relay/pins @speed pr
// brook 2026-12-30: big HTML pages, their storage and their downloads on the iPad: the rules of flow-big-page.test.mjs in WebKit
// (Safari's engine), at 402, 1180 and 1920 px. The file reads this switch when it makes its rig.
process.env.PHI_BIG_PAGE_ENGINE = 'webkit';
await import('./flow-big-page.test.mjs');
