/**
 * Rubber-stamp seal rendered as inline SVG — the moment the exact optimiser
 * locks a winning combination onto the dossier.
 */

export function Stamp({
  line1,
  line2,
  tone = "cobalt",
  className = "",
}: {
  line1: string;
  line2: string;
  tone?: "cobalt" | "crimson" | "emerald";
  className?: string;
}) {
  const stroke = tone === "crimson" ? "#B91C1C" : tone === "emerald" ? "#047857" : "#1D4ED8";
  const fill = tone === "crimson" ? "#B91C1C" : tone === "emerald" ? "#047857" : "#1D4ED8";

  return (
    <svg
      viewBox="0 0 320 132"
      role="img"
      aria-label={`${line1} ${line2}`}
      className={`stamp select-none ${className}`}
      style={{ filter: "drop-shadow(0 1px 0 rgba(15,23,42,0.06))" }}
    >
      <defs>
        <path id="stamp-arc" d="M 34 66 A 126 46 0 0 1 286 66" fill="none" />
      </defs>
      <rect
        x="6"
        y="6"
        width="308"
        height="120"
        rx="6"
        fill="none"
        stroke={stroke}
        strokeWidth="3"
        opacity="0.9"
      />
      <rect
        x="14"
        y="14"
        width="292"
        height="104"
        rx="3"
        fill="none"
        stroke={stroke}
        strokeWidth="1"
        opacity="0.55"
      />
      <text
        x="160"
        y="52"
        textAnchor="middle"
        fill={fill}
        opacity="0.95"
        style={{
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: "15px",
          letterSpacing: "0.2em",
          fontWeight: 600,
        }}
      >
        {line1.toUpperCase()}
      </text>
      <line x1="46" y1="64" x2="274" y2="64" stroke={stroke} strokeWidth="1.5" opacity="0.7" />
      <text
        x="160"
        y="92"
        textAnchor="middle"
        fill={fill}
        opacity="0.95"
        style={{
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: "21px",
          letterSpacing: "0.1em",
          fontWeight: 600,
        }}
      >
        {line2.toUpperCase()}
      </text>
      <text
        x="160"
        y="112"
        textAnchor="middle"
        fill={fill}
        opacity="0.7"
        style={{
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: "9px",
          letterSpacing: "0.34em",
        }}
      >
        PRIORART-HUNTER PRO
      </text>
      <circle cx="30" cy="112" r="7" fill="none" stroke={stroke} strokeWidth="1.5" opacity="0.6" />
      <circle cx="290" cy="112" r="7" fill="none" stroke={stroke} strokeWidth="1.5" opacity="0.6" />
    </svg>
  );
}
