// Round color sample; sparkly shades get a glitter / shimmer / cat eye / metallic look (styles in index.css)
export default function Swatch({ hex, size = 40, finish = "", className = "" }) {
  const ok = /^[0-9a-f]{6}$/i.test(hex || "");
  return (
    <span
      className={`relative overflow-hidden shrink-0 rounded-full border border-black/10 inline-flex items-center justify-center text-[10px] text-slate-400 ${className}`}
      style={{ width: size, height: size, background: ok ? "#" + hex : "repeating-linear-gradient(45deg,#eee,#eee 4px,#f8f8f8 4px,#f8f8f8 8px)" }}
    >
      {ok ? null : "?"}
      {finish && <span className={`sw-fx sw-${finish}`} aria-hidden="true" />}
    </span>
  );
}
