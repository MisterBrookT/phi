// A planted fault, to show that the bench goes red: `--import plant.mjs?slow` or `?leak` in the hub worker. Each session
// snapshot it reads then costs 10 ms more CPU, or leaves 100 KB behind. Only `bench.mjs --plant` loads this.
const kind = new URL(import.meta.url).search.slice(1), parse = JSON.parse, kept = [];
globalThis.__phiBenchKept = kept;
JSON.parse = (text, ...rest) => {
	if (String(text).length > 100_000) {
		if (kind === "leak") kept.push(Array.from({ length: 12_800 }, Math.random));
		else for (const { user } = process.cpuUsage(); process.cpuUsage().user - user < 10_000;);
	}
	return parse(text, ...rest);
};
