// Which hosts are addresses of Mac pages (port-host.ts); small, because the router reads it too.
export interface PageVars { PORT_PAGES?: unknown; PHI_ORIGIN?: unknown }
/** Both vars, or undefined: then there are no such addresses. */
export function pagesOf(env: PageVars | undefined): { pages: string; phi: string } | undefined {
	const pages = env?.PORT_PAGES, phi = env?.PHI_ORIGIN;
	return typeof pages === "string" && typeof phi === "string" && /^https?:\/\/\*-[a-z0-9.-]+(:\d+)?$/.test(pages) && /^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(phi) ? { pages, phi } : undefined;
}
/** The port a host names; 0 for a host of the pattern that names none (it gets nothing); undefined for any other host. */
export function portHost(url: URL, env: PageVars | undefined): number | undefined {
	const on = pagesOf(env), tail = on?.pages.split("*")[1];
	if (!tail || !url.host.endsWith(tail)) return undefined;
	const port = /^[1-9]\d{3,4}$/.test(url.host.slice(0, -tail.length)) ? Number(url.host.slice(0, -tail.length)) : 0;
	return port >= 1024 && port <= 65535 ? port : 0;
}
