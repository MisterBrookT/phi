// @area tools @speed commit
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {toolSettings} from '../../plugins/core/tool-settings.ts';
import {kvGet,kvSet} from '../../plugins/core/phidb.ts';
const directory=t=>{const d=mkdtempSync(join(tmpdir(),'phi-shared-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d;};
test('independent settings readers see updates and merge only changed keys',t=>{
 const d=directory(t),a=toolSettings(d),b=toolSettings(d);
 assert.deepEqual(a.read(),{});
 a.update({computer:true});assert.deepEqual(b.read(),{computer:true});
 b.update({mcp:false});assert.deepEqual(a.read(),{computer:true,mcp:false});
 a.update({computer:false});assert.deepEqual(b.read(),{computer:false,mcp:false});
 assert.deepEqual(toolSettings(d).read(),b.read(),'survives constructing a new session store');
});
// brook 2026-11-20: tool choices are code-written, so they live in phi.db kv "tools", not ~/.pi/agent/phi-tools.json.
test('malformed stored settings are not silently overwritten',t=>{
 const d=directory(t);kvSet('tools','broken',d);
 assert.throws(()=>toolSettings(d).update({mcp:true}));
 assert.equal(kvGet('tools',undefined,d),'broken');
});

// brook 2026-12-02: "web_search and fetch_content are ON by default ... everywhere." An old saved "auto" (from when
// web was deferred) must not hide them now that nothing can load them on demand; an explicit off still wins.
test('a stale auto choice for a direct tool keeps it on; off still wins', async () => {
 const {selectedTools}=await import('../../plugins/core/tool-settings.ts');
 const known=['web_search','fetch_content','computer'];
 const on=selectedTools(known,known,{web_search:'auto',fetch_content:'auto',computer:'auto'});
 assert.ok(on.includes('web_search')&&on.includes('fetch_content'));
 assert.ok(!on.includes('computer'),'auto still defers a discoverable specialist');
 assert.ok(!selectedTools(known,known,{web_search:false}).includes('web_search'));
});

// brook 2026-12-06 (config PR 2, item 7): phi.db kv "tools" holds the overrides map itself (typed values: true, false, "auto");
// the old {version: 1, overrides} wrapper is unwrapped once on read.
test('kv tools is the plain overrides map; the old wrapper is unwrapped once', t => {
 const d=directory(t);kvSet('tools',{version:1,overrides:{codemode:true,web_search:'auto'}},d);
 assert.deepEqual(toolSettings(d).read(),{codemode:true,web_search:'auto'});
 assert.deepEqual(kvGet('tools',undefined,d),{codemode:true,web_search:'auto'});
 toolSettings(d).update({question:false});
 assert.deepEqual(kvGet('tools',undefined,d),{codemode:true,web_search:'auto',question:false});
});
