const SECTIONS = [
  { id: "radar", label: "01", href: "/#radar" },
  { id: "intake", label: "02", href: "/#intake" },
  { id: "alerts", label: "03a", href: "/#alerts" },
  { id: "gates", label: "03", href: "/#gates" },
  { id: "hunt", label: "04", href: "/hunt/US10397374B2" },
  { id: "time", label: "05", href: "/time-machine/US10397374B2" },
  { id: "export", label: "06", href: "/export/US10397374B2" },
  { id: "dossier", label: "07", href: "/patent/US10397374B2" },
];

/**
 * Fixed left docket rail: rotated wordmark, numbered section anchors, live
 * PATROLL pulse. Present on every route so the platform reads as one binder.
 */
export function DocketRail() {
  return (
    <aside
      aria-label="Docket rail"
      className="fixed left-0 top-0 z-40 hidden h-screen w-[52px] flex-col items-center justify-between border-r border-hairline bg-white md:flex"
    >
      <div className="flex flex-col items-center gap-3 pt-3">
        <span className="mono-label text-slate" style={{ writingMode: "vertical-rl" }}>
          §
        </span>
        <span className="pulse-dot block h-1.5 w-1.5 rounded-full bg-emerald" />
      </div>

      <nav className="flex flex-col items-center gap-1">
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            href={s.href}
            className="mono-label w-full py-2 text-center text-slate transition-colors duration-150 hover:bg-cobalt-tint hover:text-cobalt"
            title={`Section ${s.label}`}
          >
            {s.label}
          </a>
        ))}
      </nav>

      <div className="mb-4 flex flex-col items-center gap-3">
        <span
          className="mono-label whitespace-nowrap text-slate"
          style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
        >
          PriorArt—Hunter Pro
        </span>
        <span className="mono-label text-hairline-strong">v1.0</span>
      </div>
    </aside>
  );
}
