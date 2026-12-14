# Third-party notices

Phi composes or references the following projects:

- [Pi](https://github.com/earendil-works/pi-mono) by Mario Zechner and contributors.
- [pi-computer-use](https://github.com/injaneity/pi-computer-use) by injaneity, MIT. Phi keeps its own copy of 0.5.1 in `plugins/computer` (license in `plugins/computer/helper/LICENSE`); Phi's changes: no desktop OCR on CDP browser states, wait for page load before `launch_browser`'s first snapshot, `windowId` 0 means no window; trimmed to what Phi uses (macOS only, bundled signed helper app, default options; Linux/Windows backends, config files, helper build/download scripts and Helium removed).
- [LazyPi](https://github.com/robzolkos/lazypi) by Rob Zolkos. Its package catalog and practical composition informed Phi's initial dependency selection; no LazyPi source is bundled.
- [pi-sub-anthropic](https://github.com/spksoft/pi-sub-anthropic), copyright © 2026 spksoft. Phi's `phi-anthropic` provider adapts its Node-compatible port of OMP v17.4.2.
- [lovely-mermaid](https://github.com/xl0/lovely-mermaid) by Alexey Zaytsev, Apache-2.0. Phi renders Mermaid blocks with it and adds an entity-handling fix that is pending upstream (xl0/lovely-mermaid#7).
- [OMP](https://github.com/can1357/oh-my-pi), copyright © 2025 Mario Zechner, © 2025–2026 Can Bölük, and © 2026 Stencil Labs, Inc. Portions of the Anthropic subscription transport are derived from its MIT-licensed provider implementation.
- [Lucide](https://lucide.dev) icons, ISC license (copyright Lucide Contributors, parts copyright Cole Bemis, Feather, MIT). Phi vendors a few icons from lucide-static 1.91.0 in `plugins/remote/web/core/js/01b-lucide.ts`.
- [ninja-keys](https://github.com/ssleptsov/ninja-keys) 1.2.2 by Sergei Sleptsov, MIT, bundled with [lit](https://lit.dev) 2.2.6 (copyright Google LLC, BSD-3-Clause) and [hotkeys-js](https://github.com/jaywcjlove/hotkeys) 3.8.7 (copyright Kenny Wong, MIT). Phi vendors it as one esbuild bundle (Material icon support left out), `plugins/remote/web/term/vendor/ninja-keys.js` (its header gives the rebuild command), for the command palette.

Each project remains governed by its own license and copyright notices.
