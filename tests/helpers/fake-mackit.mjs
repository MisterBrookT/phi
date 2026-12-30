// mackit as phi calls it: what it prints for the gateway, without a real service.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** A mackit whose answers are a file: {status, turn, ms}. It writes down what it was asked. */
export function fakeMackit(dir, answers) {
	const file = join(dir, "mackit.json"), log = join(dir, "mackit.log"), program = join(dir, "mackit.mjs");
	const say = a => writeFileSync(file, JSON.stringify(a)); say(answers); writeFileSync(log, "");
	writeFileSync(program, `import{appendFileSync,readFileSync}from"node:fs";const a=JSON.parse(readFileSync(${JSON.stringify(file)},"utf8")),w=process.argv.slice(2);if(w[0]!=="status")appendFileSync(${JSON.stringify(log)},w.join(" ")+"\\n");
const d=w[0]==="status"?a.status:a.turn;setTimeout(()=>{console.log(typeof d==="string"?d:JSON.stringify(d));process.exit(d?.error?3:0)},w[0]==="status"?0:a.ms??0)`);
	return { cmd: [process.execPath, program], say, asked: () => readFileSync(log, "utf8").split("\n").filter(Boolean) };
}
export const ON = { version: 1, name: "cliproxy", wanted: "on", state: "on", reason: null, canSwitch: true, parts: [], error: null };
export const OFF = { ...ON, wanted: "off", state: "off" };
export const NOT_HERE = { version: 1, name: "cliproxy", error: { code: "unknown_service", message: "no such service" } };
