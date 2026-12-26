// A Pi extension of the bench: how often a session started in this process, so a bench knows when a start or a /reload is done.
export default pi => { pi.on("session_start", () => { globalThis.__phiBenchStarts = (globalThis.__phiBenchStarts ?? 0) + 1; }); };
