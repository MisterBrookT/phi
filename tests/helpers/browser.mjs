// One browser per test file, a new context per test (brook 11-27, test audit step 7). Launching costs 70-160 ms; a
// context 40-50 ms. Usage at the top level of a test file:
//   const browser = useBrowser();          // chromium; useBrowser("webkit") for webkit
//   test("...", async t => { const page = await newPage(t, { viewport: { width: 402, height: 874 } }); ... });
import test from "node:test";
import { chromium, webkit } from "playwright";

let shared;
/** Launch once in before(), close in after(); returns a proxy usable like a Browser. */
export function useBrowser(kind = "chromium", options = {}) {
	test.before(async () => { shared = await (kind === "webkit" ? webkit : chromium).launch(options); });
	test.after(() => shared?.close());
	return new Proxy({}, { get: (_, k) => { const v = shared[k]; return typeof v === "function" ? v.bind(shared) : v; } });
}

/** A page in a fresh context, closed when the test ends. */
export async function newPage(t, contextOptions = {}) {
	const ctx = await shared.newContext(contextOptions);
	t.after(() => ctx.close());
	return ctx.newPage();
}

// The /v2/ page spawns no shell on a visit with no tab (#158). A test that needs a terminal opens one the way
// brook does (New terminal) and waits for it to be active; a page that already has a tab, or v1, is left as is.
export async function ensureTab(page) {
	await page.evaluate(() => (typeof newTab === "function" && typeof tabs !== "undefined" && !tabs.size ? newTab().then(() => 0) : 0));
	await page.waitForFunction(() => typeof tabs === "undefined" || !!tabs.get(active), null, { timeout: 30000 });
}
