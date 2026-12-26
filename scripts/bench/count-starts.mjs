// A Pi extension of the bench: how often a session started in this process, so a bench knows when a start or a /reload is
// done. With `bench.mjs --plant` (plant.mjs) each start also costs 1 s more CPU, or leaves 2 MB behind.
export default pi => {
	pi.on("session_start", () => {
		const plant = globalThis.__phiBenchPlant;
		if (plant?.kind === "leak") plant.kept.push(Array.from({ length: 262_144 }, Math.random));
		if (plant?.kind === "slow") for (const { user } = process.cpuUsage(); process.cpuUsage().user - user < 1_000_000;);
		globalThis.__phiBenchStarts = (globalThis.__phiBenchStarts ?? 0) + 1;
	});
};
