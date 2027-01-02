// Fast mode is the add-on's (its plugins/shared/fast-mode.ts); phi only shows its /tool row on or off. Both read this one switch.
const stateKey = Symbol.for("@brooktang/pi-x/fast-mode");
export const isFastModeEnabled = (): boolean => (globalThis as { [stateKey]?: boolean })[stateKey] === true;
