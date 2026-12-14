// The frame an HTML preview runs in (brook 11-23: "one code path that works on any network"). Both the relay Worker and
// the hub serve this tiny shell at /phi-frame. The phone loads it in an iframe with sandbox="allow-scripts" (no
// allow-same-origin), then posts the bundled page (one self-contained HTML file from the Mac, every asset inlined) into
// it; the shell writes it over itself. Its own CSP stays with the document: no network at all (only data:/blob:), so the
// page can run its modules and WebGL but can neither read the phi token / localStorage (opaque origin) nor call anything.
export const webFrameHtml = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff"><script>addEventListener("message",function(e){if(e.source!==parent||!e.data||typeof e.data.phiPage!=="string")return;document.open();document.write(e.data.phiPage);document.close()},{once:true});parent.postMessage({phiFrameReady:1},"*")</script>`;
export const webFrameCsp = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; media-src blob: data:; connect-src blob: data:; worker-src blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-modals allow-pointer-lock allow-popups";
export const webFrameHeaders: Record<string, string> = {
  "content-type": "text/html; charset=utf-8", "content-security-policy": webFrameCsp, "cache-control": "no-store",
  "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
};
