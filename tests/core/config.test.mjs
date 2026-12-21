// @area tools @speed commit
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, lstatSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readConfig, configProblem, writeInspectorTabs } from '../../plugins/core/config.ts';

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
	writeInspectorTabs([{ name: 'Info', icon: 'info', sections: ['cwd'] }], h);
	assert.ok(lstatSync(inspector).isSymbolicLink());
	assert.equal(JSON.parse(readFileSync(target, 'utf8')).cron.finished, true);
	assert.equal(readFileSync(join(h, 'config.json'), 'utf8'), legacy);
	writeFileSync(join(dir, 'settings.json'), '{"release":{}}');
	assert.match(configProblem(h), /settings\.json.*release/);
	assert.equal(readConfig(h).remote.theme.light, 'floating-card');
});
