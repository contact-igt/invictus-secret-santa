import type { ReactNode } from "react";

const BOX = "-2 -30 328 328";
// A sprig and dots, repeated as the wrapping-paper print.
const PRINT: [number, number][] = [
  [62, 168], [88, 206], [58, 234], [166, 186], [188, 222], [158, 250],
];

/** Drawn in layers so the name card can rise from between the inside and the front of the box. */
export default function GiftBox({ open, busy, children }: { open: boolean; busy?: boolean; children?: ReactNode }) {
  return (
    <div className="gift" data-open={open} data-busy={Boolean(busy && !open)}>
      <svg viewBox={BOX} aria-hidden>
        <ellipse cx="166" cy="277" rx="150" ry="17" fill="#0E0E0E" opacity=".28" />
        <path d="M36 132 118 110 288 128 206 150z" fill="#0E0E0E" />
      </svg>

      <div className="gift-card" aria-hidden={!open}>{open && children}</div>

      <svg viewBox={BOX} aria-hidden>
        <path d="M36 132 206 150V290L36 262z" fill="#2AB182" />
        <path d="M206 150 288 128V256L206 290z" fill="#2AB182" />
        <path d="M206 150 288 128V256L206 290z" fill="#00543F" opacity=".45" />
        <g fill="none" stroke="#EBF8F3" strokeWidth="2.4" strokeLinecap="round" opacity=".75">
          {PRINT.map(([x, y]) => (
            <path key={x} d={`M${x} ${y + 9}v-18m0 5-5-4m5 4 5-4m-5 10-6-4m6 4 6-4`} />
          ))}
        </g>
        <g fill="#EBF8F3" opacity=".6">
          <circle cx="84" cy="164" r="2.5" /><circle cx="60" cy="200" r="2.5" /><circle cx="90" cy="244" r="2.5" />
          <circle cx="190" cy="180" r="2.5" /><circle cx="160" cy="216" r="2.5" /><circle cx="188" cy="260" r="2.5" />
        </g>
        <path d="M108 139.6 136 142.6V278.5L108 273.9z" fill="#EBF8F3" />
        <path d="M236 142 256 136.6V269.3L236 277.6z" fill="#EBF8F3" />
        <path d="M236 142 256 136.6V269.3L236 277.6z" fill="#00543F" opacity=".22" />
        <path d="M36 132 206 150 288 128V138L206 163 36 144z" fill="#0E0E0E" opacity=".16" />
      </svg>

      <svg viewBox={BOX} aria-hidden>
        <g className="gift-lid">
          <path d="M26 104 118 80 298 98 206 122z" fill="#2AB182" />
          <path d="M26 104 118 80 298 98 206 122z" fill="#FFFFFF" opacity=".22" />
          <path d="M106 112 138 115.2 230 91.2 198 88z" fill="#EBF8F3" />
          <path d="M234 114.7 258 108.4 78 90.4 54 96.7z" fill="#EBF8F3" />
          <path d="M26 104 206 122V154L26 134z" fill="#2AB182" />
          <path d="M206 122 298 98V128L206 154z" fill="#2AB182" />
          <path d="M206 122 298 98V128L206 154z" fill="#00543F" opacity=".45" />
          <path d="M106 112 138 115.2V146.4L106 142.9z" fill="#EBF8F3" />
          <path d="M234 114.7 258 108.4V139.3L234 146.1z" fill="#EBF8F3" />
          <path d="M234 114.7 258 108.4V139.3L234 146.1z" fill="#00543F" opacity=".22" />
          <g strokeLinejoin="round">
            <path d="M156 98C138 104 118 112 98 128L112 128 118 140C132 122 148 110 164 102z" fill="#EBF8F3" stroke="#00543F" strokeWidth="2" />
            <path d="M168 98C184 104 200 110 212 126L200 128 196 140C184 122 172 112 160 102z" fill="#EBF8F3" stroke="#00543F" strokeWidth="2" />
            <path d="M160 98C132 104 84 94 82 62 80 30 128 32 160 92z" fill="#EBF8F3" stroke="#00543F" strokeWidth="2" />
            <path d="M154 90C136 88 106 82 104 64 103 50 130 54 154 90z" fill="#00543F" opacity=".55" />
            <path d="M164 98C192 104 240 94 242 62 244 30 196 32 164 92z" fill="#EBF8F3" stroke="#00543F" strokeWidth="2" />
            <path d="M170 90C188 88 218 82 220 64 221 50 194 54 170 90z" fill="#00543F" opacity=".55" />
            <rect x="147" y="78" width="30" height="27" rx="10" fill="#FFFFFF" stroke="#00543F" strokeWidth="2" />
          </g>
        </g>
      </svg>
    </div>
  );
}
