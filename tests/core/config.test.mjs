// @area tools @speed commit
// @passes-on-base 2027-01-02 taken over from phi's add-on, which tested phi's own code; the code did not change
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, lstatSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { configDefaults, configLookWarnings, configProblem, readConfig, writeDensity, writeInspectorTabs } from '../../plugins/core/config.ts';

test('UI overrides inherit legacy keys, reload safely, and save through the inspector link', t => {
	const h = mkdtempSync(join(tmpdir(), 'phi-ui-')), dir = join(h, 'config');
	t.after(() => rmSync(h, { recursive: true, force: true }));
	mkdirSync(dir);
	const legacy = JSON.stringify({ remote: { theme: { dark: 'glass-light' } } });
	writeFileSync(join(h, 'config.json'), legacy);
	assert.equal(readConfig(h).remote.theme.dark, 'glass-light');
	writeFileSync(join(dir, 'settings.json'), '{"theme":{"light":"floating-card"}}');
	assert.deepEqual(readConfig(h).remote.theme, { light: 'floating-card', dark: 'glass-light' });
	const target = join(h, 'linked.json'), inspector = join(dir, 'inspector.json');
	writeFileSync(target, '{"cron":{"finished":true}}');
	symlinkSync('../linked.json', inspector);
	writeInspectorTabs(tabs => tabs.slice(0, 1), h);
	assert.ok(lstatSync(inspector).isSymbolicLink());
	assert.equal(JSON.parse(readFileSync(target, 'utf8')).cron.finished, true);
	assert.equal(readFileSync(join(h, 'config.json'), 'utf8'), legacy);
	writeFileSync(join(dir, 'settings.json'), '{"release":{}}');
	assert.equal(configProblem(h), undefined);
	assert.match(configLookWarnings(h).join(), /settings\.json release: unknown key/);
	assert.deepEqual(readConfig(h).remote.theme, { light: configDefaults().remote.theme.light, dark: 'glass-light' });
});

// tools 2026-12-27 (`density` renamed: the old and the new release each refused the other's word, and a new process then read no config at
// all). Rule: a wrong value or an unknown key in a look file (config/settings.json, inspector.json, sidebar.json) takes its default and is
// named in a warning; the rest of that file and all of config.json hold. config.json itself (accounts, models, transports) stays strict.
test('a wrong look value takes its default and is named; the rest of the config holds, accounts stay strict', t => {
	const h = mkdtempSync(join(tmpdir(), 'phi-look-')), dir = join(h, 'config'), settings = join(dir, 'settings.json');
	t.after(() => rmSync(h, { recursive: true, force: true }));
	mkdirSync(dir);
	writeFileSync(join(h, 'config.json'), '{"accounts":[{"id":"a"}]}');
	writeFileSync(settings, '{"density":"from-another-release","later":1,"theme":{"light":7,"dark":"glass-light"}}');
	writeFileSync(join(dir, 'inspector.json'), '{"tabs":[{"name":""}],"cron":{"finished":true}}');
	writeFileSync(join(dir, 'sidebar.json'), '[]');
	const c = readConfig(h), d = configDefaults();
	assert.equal(configProblem(h), undefined);
	assert.equal(c.accounts[0].id, 'a');
	assert.equal(c.density, d.density);
	assert.deepEqual(c.remote.theme, { light: d.remote.theme.light, dark: 'glass-light' });
	assert.deepEqual([c.inspector.tabs, c.inspector.cron.finished], [d.inspector.tabs, true]);
	const warnings = configLookWarnings(h);
	assert.equal(warnings.length, 5, warnings.join('\n'));
	for (const [i, re] of [/settings\.json density: must be one of/, /settings\.json later: unknown key/, /settings\.json theme\.light: must be/, /inspector\.json tabs\[0\]\.name: must be/, /sidebar\.json \(top\): must be an object/].entries()) assert.match(warnings[i], re);
	// Saving one value works beside the others and leaves them as they are.
	writeDensity('verbose', h);
	assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), { density: 'verbose', later: 1, theme: { light: 7, dark: 'glass-light' } });
	assert.throws(() => writeDensity('from-another-release', h), /density: must be one of/);
	writeFileSync(join(h, 'config.json'), '{"accounts":[{"id":"a","provider":"nobody"}]}');
	assert.match(configProblem(h), /accounts\[0\]\.provider: must be one of/);
});

test('no config file: every knob is its default; phi alone has three', async t => {
	const h = mkdtempSync(join(tmpdir(), 'phi-knobs-')); t.after(() => rmSync(h, { recursive: true, force: true }));
	assert.deepEqual(readConfig(h).knobs, configDefaults().knobs);
	const { leaves } = await import('../../plugins/core/config-schema.ts');
	assert.deepEqual(leaves().map(l => l.path).filter(p => p.startsWith('knobs.')).sort(), ['knobs.reload.afterDeploy', 'knobs.ui.aboveInput', 'knobs.ui.footer'], 'a plugin adds its own');
});
