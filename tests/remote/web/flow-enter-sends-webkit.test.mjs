// @area ui-phone @speed pr
// brook 2026-12-31: Enter on his iPad keyboard: the rules of flow-enter-sends.test.mjs in WebKit (Safari's engine). With this switch
// that file calls webkit.launch().
process.env.PHI_ENTER_ENGINE = "webkit";
await import("./flow-enter-sends.test.mjs");
