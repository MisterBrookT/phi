// @area ui-phone @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// brook 11-05: a 4u mermaid diagram too wide for any layout showed as raw source on the phone.
// Now the phone gets a readable outline (groups, items, arrows) that fits the screen, never the ```mermaid source.
import assert from "node:assert/strict";
import test from "node:test";
import { renderRemoteMarkdown } from "../../../plugins/remote/session/remote-markdown.ts";
import { renderFitted } from "../../../plugins/core/mermaid.ts";

const src = `flowchart TB
  subgraph You["You (Mac, iPhone, iPad)"]
    phi[Phi: agent workbench, phone remote, 4u]
  end
  subgraph Mac["Mac helpers"]
    kaji[Kaji: menu bar account rings]
    netkit[netkit: several Tailscale networks]
    securekit[securekit: read-only security check]
    mackit[mackit: Mac health]
  end
  subgraph ML["ML work (DGX, A800s)"]
    mlkit[mlkit: job queue, serving, watch, deploy]
    dashkit[dashkit: experiments and results page]
  end
  subgraph Side["Side tools"]
    pinpoint[pinpoint: comment on a preview site]
    dockit[dockit: test docs with fresh agents]
    yiyi[yiyi: translation app]
    taptalk[taptalk: tap to talk]
  end
  phi --> mlkit
  dashkit --> mlkit
  kaji --> phi`;

test("a flowchart no layout can fit becomes an outline that fits the phone", () => {
	const html = renderRemoteMarkdown("Your kits.\n\n```mermaid\n" + src + "\n```\n");
	assert.doesNotMatch(html, /flowchart TB|subgraph|diagram failed/);
	const pre = html.match(/<figure class="diagram"[^>]*><pre>([\s\S]*?)<\/pre>/)[1];
	const lines = pre.split("\n");
	assert.ok(Math.max(...lines.map(l => [...l].length)) <= 44, "fits the phone column");
	for (const want of ["You (Mac, iPhone, iPad)", "Mac helpers", "ML work (DGX, A800s)", "Side tools", "  - yiyi: translation app", "Phi → mlkit", "dashkit → mlkit", "Kaji → Phi"]) assert.ok(lines.includes(want), want);
});

test("diagrams that fit keep their boxes (outline is only the last resort)", () => {
	const small = renderFitted("flowchart LR\n  a[A] --> b[B]", 44);
	assert.match(small.plain.join("\n"), /┌/);
});

