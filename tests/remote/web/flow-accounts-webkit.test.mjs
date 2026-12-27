// @area ui-phone @speed pr
// brook 2026-12-27: he signs in on the iPad, leaving Phi for Safari in the middle. The accounts panel's rules
// (flow-accounts-panel.test.mjs) in WebKit at 402 and 1180: with this switch that file calls useBrowser("webkit"), which is webkit.launch().
process.env.PHI_TEST_WEBKIT = "1";
await import("./flow-accounts-panel.test.mjs");
