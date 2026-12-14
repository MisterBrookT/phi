// Phone page CSS, verbatim, in page order (split, brook 11-10).
export default String.raw`#snipLayer{position:fixed;inset:0;z-index:9999;cursor:crosshair;background:color-mix(in srgb,var(--palette-shadow) 18%,transparent);touch-action:none}
#snipLayer .snip-box{position:fixed;border:1.5px solid var(--palette-white);box-shadow:0 0 0 9999px color-mix(in srgb,var(--palette-shadow) 28%,transparent);background:transparent}
#snipLayer .snip-tip{position:fixed;left:50%;top:40%;transform:translateX(-50%);margin:0;padding:6px 12px;border-radius:8px;background:color-mix(in srgb,var(--palette-shadow) 60%,transparent);color:var(--palette-white);font-size:var(--size)}
`;
