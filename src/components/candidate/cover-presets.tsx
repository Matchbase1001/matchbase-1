import type { ReactNode } from "react";
import type { CoverPresetId } from "@/lib/domain/types";

/** Original banner artwork. Quiet enough to sit behind a name and a photograph. */
export function CoverArt({ id, className }: { id: CoverPresetId; className?: string }) {
  return (
    <svg viewBox="0 0 1200 320" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label={labelFor(id)}>
      {art[id]}
    </svg>
  );
}

function labelFor(id: CoverPresetId) {
  return `${id} cover`;
}

const art: Record<CoverPresetId, ReactNode> = {
  architectural: (
    <>
      <rect width="1200" height="320" fill="#14213d" />
      <rect x="80" y="40" width="280" height="240" fill="#1d3058" />
      <rect x="400" y="90" width="180" height="190" fill="#243864" />
      <rect x="620" y="30" width="220" height="260" fill="#1a2b4e" />
      <rect x="880" y="110" width="240" height="170" fill="#2a4174" />
      <path d="M0 250 H1200" stroke="#3563e9" strokeOpacity="0.35" />
    </>
  ),
  coastal: (
    <>
      <rect width="1200" height="320" fill="#e7f1f4" />
      <path d="M0 190 C180 150 280 230 460 200 C680 160 760 230 980 190 C1100 168 1160 180 1200 170 V320 H0 Z" fill="#8fb8c9" />
      <path d="M0 230 C200 200 320 260 520 230 C760 190 860 250 1200 220 V320 H0 Z" fill="#3563e9" fillOpacity="0.55" />
      <path d="M0 270 C240 250 400 290 640 260 C900 228 1040 270 1200 250 V320 H0 Z" fill="#14213d" fillOpacity="0.85" />
    </>
  ),
  nature: (
    <>
      <rect width="1200" height="320" fill="#eef3ea" />
      <circle cx="180" cy="80" r="70" fill="#d5e2cc" />
      <path d="M0 210 C160 160 240 240 420 190 C620 130 700 220 920 180 C1060 154 1140 190 1200 176 V320 H0 Z" fill="#b7c9a8" />
      <path d="M0 260 C200 220 360 280 600 240 C860 196 980 250 1200 230 V320 H0 Z" fill="#6e8b74" />
    </>
  ),
  gradient: (
    <>
      <rect width="1200" height="320" fill="#14213d" />
      <rect x="280" width="920" height="320" fill="#3563e9" />
      <rect x="760" width="440" height="320" fill="#d7e2fb" />
      <circle cx="980" cy="40" r="160" fill="#ffffff" fillOpacity="0.28" />
    </>
  ),
  geometric: (
    <>
      <rect width="1200" height="320" fill="#f4f6fb" />
      <polygon points="0,320 280,40 460,320" fill="#dbe4fa" />
      <polygon points="360,320 640,20 900,320" fill="#3563e9" fillOpacity="0.22" />
      <polygon points="760,320 1040,80 1200,320" fill="#14213d" fillOpacity="0.18" />
      <polygon points="120,0 260,0 180,140" fill="#14213d" fillOpacity="0.12" />
    </>
  ),
  neutral: (
    <>
      <rect width="1200" height="320" fill="#ece8e1" />
      <rect x="0" y="200" width="1200" height="120" fill="#d9d3c8" />
      <rect x="70" y="48" width="360" height="8" fill="#14213d" fillOpacity="0.18" />
      <rect x="70" y="72" width="180" height="8" fill="#14213d" fillOpacity="0.1" />
    </>
  ),
  colour: (
    <>
      <rect width="1200" height="320" fill="#14213d" />
      <circle cx="240" cy="160" r="150" fill="#3563e9" fillOpacity="0.9" />
      <circle cx="620" cy="90" r="130" fill="#7aa2ff" fillOpacity="0.75" />
      <circle cx="980" cy="200" r="170" fill="#f0c27a" fillOpacity="0.8" />
    </>
  ),
  urban: (
    <>
      <rect width="1200" height="320" fill="#1c2433" />
      <rect x="40" y="90" width="70" height="230" fill="#2c3648" />
      <rect x="130" y="140" width="90" height="180" fill="#3a465c" />
      <rect x="240" y="60" width="110" height="260" fill="#2a3344" />
      <rect x="370" y="120" width="80" height="200" fill="#46536c" />
      <rect x="470" y="40" width="140" height="280" fill="#323c50" />
      <rect x="630" y="100" width="90" height="220" fill="#52627f" />
      <rect x="740" y="70" width="120" height="250" fill="#2e384b" />
      <rect x="880" y="130" width="100" height="190" fill="#3d4a62" />
      <rect x="1000" y="50" width="150" height="270" fill="#283140" />
      <rect x="0" y="250" width="1200" height="2" fill="#f0c27a" fillOpacity="0.7" />
    </>
  ),
  organic: (
    <>
      <rect width="1200" height="320" fill="#f7f1e8" />
      <ellipse cx="260" cy="180" rx="280" ry="140" fill="#e4d3be" />
      <ellipse cx="720" cy="120" rx="240" ry="120" fill="#d7c2a4" />
      <ellipse cx="1020" cy="210" rx="260" ry="130" fill="#c9b497" />
    </>
  ),
  monochrome: (
    <>
      <rect width="1200" height="320" fill="#f5f5f5" />
      <rect x="0" y="0" width="420" height="320" fill="#111111" />
      <rect x="420" y="0" width="8" height="320" fill="#ffffff" />
      <circle cx="860" cy="160" r="90" fill="none" stroke="#111111" strokeWidth="10" />
    </>
  ),
};
