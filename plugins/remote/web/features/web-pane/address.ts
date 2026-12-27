// What the browser tab's address field understands (brook 12-27). Pure: the page runs these functions verbatim (19-web-pane.ts).

/** A port, or localhost with one: a page on the Mac. */
export function webMacAddress(text: string): { url: string } | { say: string } | null {
	const m = /^(?:(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)(?::(\d*))?|:?(\d+))(?=$|[/?#])(.*)$/i.exec(text);
	if (!m) return null;
	const port = Number(m[1] || m[2]);
	if (!port) return { say: "Add the port, such as localhost:3000." };
	if (port > 65535) return { say: `${m[1] || m[2]} is not a port: they end at 65535.` };
	if (port < 1024) return { say: "Phi does not open ports under 1024." };
	return { url: new URL(`http://localhost:${port}${m[3].startsWith("/") ? "" : "/"}${m[3]}`).href };
}

/** Without http(s):// in front only what looks like a host is an address: a name with an ending, or four numbers. */
export function webHostLike(text: string): boolean {
	const host = text.split(/[/?#:]/)[0];
	return !/[\s@]/.test(text) && (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^[^.\s]+(\.[^.\s]+)*\.(?!\d+$)[^.\s]{2,}$/.test(host));
}

/** The address he typed, or one line that says why it is none. No search. */
export function webAddress(input: string): { url: string } | { say: string } {
	const text = input.trim(), short = text.length > 40 ? text.slice(0, 40) + "…" : text;
	if (!text) return { say: "Type an address, or a port of the Mac such as 3000." };
	const mac = webMacAddress(text);
	if (mac) return mac;
	const full = /^https?:\/\//i.test(text);
	if (!full && /^[a-z][a-z0-9+.-]*:(?!\d)\S/i.test(text)) return { say: "Phi opens http and https addresses only." };
	if (full || webHostLike(text)) {
		// Machines at home (four numbers, .local) have no certificate.
		try { return { url: new URL(full ? text : (/^[\d.]+(?=$|[/?#:])|^[^/?#:]+\.local(?=$|[/?#:])/i.test(text) ? "http://" : "https://") + text).href }; } catch { /* said below */ }
	}
	return { say: `"${short}" is not an address. There is no web search here.` };
}

/** An address as he reads it: /pin/3000/x on Phi's own address is localhost:3000/x; https:// is left out. */
export function webShown(url: string, origin: string): string {
	const pin = url.startsWith(origin + "/pin/") ? "localhost:" + url.slice(origin.length + 5) : url.replace(/^https:\/\//i, "").replace(/^http:\/\/(?=localhost[:/]|127\.0\.0\.1[:/])/i, "");
	return /^[^/?#]*:?[^/?#]*\/$/.test(pin) ? pin.slice(0, -1) : pin;
}
