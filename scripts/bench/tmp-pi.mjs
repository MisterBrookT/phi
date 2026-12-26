// TEMPORARY: the samples behind pi.phi.memory and pi.reload.heapGrowth
import { piPart } from "./pi.mjs";
for (let i = 0; i < 5; i++) { const r = await piPart(); console.log("RESULT " + JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, +v.toFixed(2)])))); }
process.exit();
