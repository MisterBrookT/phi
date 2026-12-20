// Builds (or reuses) every Rust binary of the release this script sits in (plugins/remote/hub/rust-bin.ts buildAll);
// release.mjs runs it so a crate that does not build fails the release. Prints the binary paths.
import { fileURLToPath } from "node:url";
import { buildAll } from "../plugins/remote/hub/rust-bin.ts";

console.log((await buildAll(fileURLToPath(new URL("..", import.meta.url)))).join("\n"));
