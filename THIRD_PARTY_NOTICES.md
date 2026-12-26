# Third-party notices

Phi composes or references the following projects:

- [Pi](https://github.com/earendil-works/pi-mono) by Mario Zechner and contributors.
- [LazyPi](https://github.com/robzolkos/lazypi) by Rob Zolkos. Its package catalog and practical composition informed Phi's initial dependency selection; no LazyPi source is bundled.
- [lovely-mermaid](https://github.com/xl0/lovely-mermaid) by Alexey Zaytsev, Apache-2.0. Phi renders Mermaid blocks with it and adds an entity-handling fix that is pending upstream (xl0/lovely-mermaid#7).
- [Lucide](https://lucide.dev) icons, ISC license (copyright Lucide Contributors, parts copyright Cole Bemis, Feather, MIT). Phi vendors a few icons from lucide-static 1.91.0 in `plugins/remote/web/core/js/01b-lucide.ts`.
- [ninja-keys](https://github.com/ssleptsov/ninja-keys) 1.2.2 by Sergei Sleptsov, MIT, bundled with [lit](https://lit.dev) 2.2.6 (copyright Google LLC, BSD-3-Clause) and [hotkeys-js](https://github.com/jaywcjlove/hotkeys) 3.8.7 (copyright Kenny Wong, MIT). Phi vendors it as one esbuild bundle (Material icon support left out), `plugins/remote/web/assets/vendor/ninja-keys.js` (its header gives the rebuild command), for the command palette.

Each project remains governed by its own license and copyright notices.
