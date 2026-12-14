#!/usr/bin/env node
// config-docs: print the config.json key table from the schema into docs/data-model.md, between the markers
// <!-- config-table --> and <!-- /config-table --> (brook 12-06: the docs table is generated from the schema).
import { readFileSync, writeFileSync } from "node:fs";
import { configDefaults } from "../plugins/core/config.ts";
import { docsTable } from "../plugins/core/config-schema.ts";

const f = new URL("../docs/data-model.md", import.meta.url).pathname, s = readFileSync(f, "utf8");
const a = "<!-- config-table -->", b = "<!-- /config-table -->", i = s.indexOf(a), j = s.indexOf(b);
if (i < 0 || j < i) { console.error(`no ${a} ... ${b} in ${f}`); process.exit(1); }
writeFileSync(f, `${s.slice(0, i + a.length)}\n${docsTable(configDefaults())}\n${s.slice(j)}`);
console.log(`wrote the config table into ${f}`);
