// A planted fault, to show that the bench goes red: `--import plant.mjs?slow` or `?leak`. In the hub worker each session
// snapshot it reads then costs 10 ms more CPU, or leaves 100 KB behind; in Pi each session start does (count-starts.mjs).
// Only `bench.mjs --plant` loads this.
const kind = new URL(import.meta.url).search.slice(1), parse = JSON.parse, kept = [];
globalThis.__phiBenchPlant = { kind, kept };
JSON.parse = (text, ...rest) => {
	if (String(text).length > 100_000) {
		if (kind === "leak") kept.push(Array.from({ length: 12_800 }, Math.random));
		else for (const { user } = process.cpuUsage(); process.cpuUsage().user - user < 10_000;);
	}
	return parse(text, ...rest);
};
