import type { ReactNode } from "react";
import type { CoverPresetId } from "@/lib/domain/types";
import { COVER_PRESETS } from "@/lib/profile/covers";

/** Banner artwork. The profile photo covers the lower edge, so the drawing sits in the upper two thirds. */
export function CoverArt({ id, className }: { id: CoverPresetId; className?: string }) {
  return (
    <svg viewBox="0 0 1200 320" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label={labelFor(id)}>
      {art[id]}
    </svg>
  );
}

function labelFor(id: CoverPresetId) {
  return `${COVER_PRESETS.find((cover) => cover.id === id)?.label ?? id} cover`;
}

const art: Record<CoverPresetId, ReactNode> = {
  dusk: (
    <>
      <rect width="1200" height="320" fill="#10182c" />
      <rect width="1200" height="118" fill="#1a2d52" />
      <rect y="118" width="1200" height="42" fill="#3d62b0" />
      <path d="M0 156 C200 140 360 172 540 150 C740 126 900 146 1200 132 V210 H0 Z" fill="#e0a15a" />
      <path d="M0 178 C220 156 400 196 640 168 C880 142 1040 166 1200 154 V320 H0 Z" fill="#10182c" />
      <circle cx="820" cy="128" r="26" fill="#f6e0b0" />
      <circle cx="820" cy="128" r="48" fill="#f0c27a" fillOpacity="0.28" />
      <path d="M40 168 C110 142 170 156 240 146 C300 138 340 158 400 150 L360 186 C270 198 160 184 70 196 Z" fill="#243656" />
      <path d="M620 162 C700 140 780 152 860 136 C930 124 990 140 1060 128 L1020 176 C940 188 840 176 740 188 Z" fill="#1c3054" />
      <path d="M980 150 C1060 128 1140 140 1200 124 V188 H1040 Z" fill="#2a4068" />
      <ellipse cx="180" cy="52" rx="78" ry="14" fill="#d7e2fb" fillOpacity="0.18" />
      <ellipse cx="250" cy="64" rx="40" ry="10" fill="#ffffff" fillOpacity="0.12" />
      <ellipse cx="520" cy="36" rx="58" ry="11" fill="#d7e2fb" fillOpacity="0.12" />
      {[
        [96, 28],
        [150, 48],
        [390, 22],
        [640, 30],
        [700, 16],
        [1048, 26],
        [1136, 48],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill="#f7f1e4" />
      ))}
      <rect x="806" y="196" width="28" height="3" rx="1" fill="#f6e0b0" fillOpacity="0.7" />
      <rect x="814" y="210" width="16" height="2" rx="1" fill="#f6e0b0" fillOpacity="0.4" />
      <rect x="820" y="222" width="8" height="2" rx="1" fill="#f6e0b0" fillOpacity="0.25" />
    </>
  ),
  coastal: (
    <>
      <rect width="1200" height="320" fill="#e7f4f7" />
      <circle cx="190" cy="58" r="28" fill="#f4e2b8" />
      <circle cx="190" cy="58" r="48" fill="#f0c27a" fillOpacity="0.2" />
      <path d="M820 118 C910 86 1000 96 1090 72 C1140 58 1170 66 1200 60 V130 C1110 112 1020 124 930 116 C870 110 830 126 780 118 Z" fill="#9ec0ce" />
      <path d="M0 128 C160 100 280 150 460 122 C660 90 780 148 990 116 C1100 98 1160 112 1200 104 V168 H0 Z" fill="#d5e8ee" />
      <path d="M0 158 C190 128 320 176 530 146 C760 112 880 168 1100 138 C1150 128 1180 136 1200 130 V200 H0 Z" fill="#7eb0c4" />
      <path d="M60 150 C96 142 122 152 152 144" fill="none" stroke="#f7fbfc" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M240 138 C278 128 312 140 350 130" fill="none" stroke="#f7fbfc" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M620 126 C662 116 696 130 740 118" fill="none" stroke="#f7fbfc" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M0 196 C210 164 360 214 590 182 C840 146 980 198 1200 168 V260 H0 Z" fill="#3563e9" fillOpacity="0.78" />
      <path d="M90 206 C126 196 154 208 190 198" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.75" />
      <path d="M430 190 C474 178 510 194 556 182" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.65" />
      <path d="M880 176 C924 166 960 180 1004 168" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.6" />
      <path d="M0 246 C230 220 400 270 660 236 C920 200 1060 242 1200 220 V320 H0 Z" fill="#14213d" />
      <path d="M1008 132 L1024 84 L1040 132" fill="none" stroke="#14213d" strokeWidth="2" strokeLinejoin="round" />
      <path d="M1024 98 V140" stroke="#14213d" strokeWidth="1.5" />
    </>
  ),
  nature: (
    <>
      <rect width="1200" height="320" fill="#e7f0e4" />
      <circle cx="1040" cy="48" r="22" fill="#f4e7c4" />
      <path d="M0 150 C200 112 340 164 540 128 C760 88 920 140 1200 108 V190 H0 Z" fill="#d7e4ce" />
      <path d="M80 156 L108 92 L136 156 Z" fill="#8eaa8a" />
      <path d="M96 132 L114 86 L132 132 Z" fill="#5e7d68" />
      <path d="M168 162 L202 78 L236 162 Z" fill="#6e8b74" />
      <path d="M186 128 L210 70 L234 128 Z" fill="#3f5c4c" />
      <path d="M250 158 L278 100 L306 158 Z" fill="#8eaa8a" />
      <path d="M300 168 L340 72 L380 168 Z" fill="#5e7d68" />
      <path d="M322 128 L348 64 L374 128 Z" fill="#3f5c4c" />
      <path d="M400 160 L426 112 L452 160 Z" fill="#6e8b74" />
      <path d="M470 164 L508 84 L546 164 Z" fill="#5e7d68" />
      <path d="M490 130 L516 76 L542 130 Z" fill="#3f5c4c" />
      <path d="M560 158 L584 118 L608 158 Z" fill="#8eaa8a" />
      <rect x="108" y="156" width="4" height="14" fill="#4d3b2a" />
      <rect x="214" y="162" width="5" height="16" fill="#4d3b2a" />
      <rect x="354" y="168" width="5" height="14" fill="#4d3b2a" />
      <rect x="522" y="164" width="4" height="14" fill="#4d3b2a" />
      <path d="M0 186 C220 156 380 210 620 176 C860 140 1020 190 1200 164 V230 H0 Z" fill="#7d9c7a" />
      <path d="M0 228 C250 196 420 252 680 216 C940 178 1080 224 1200 204 V320 H0 Z" fill="#3f5c4c" />
      <path d="M700 70 l8 6 8-6" fill="none" stroke="#5e7d68" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M752 52 l7 5 7-5" fill="none" stroke="#5e7d68" strokeWidth="1.7" strokeLinecap="round" />
    </>
  ),
  gradient: (
    <>
      <rect width="1200" height="320" fill="#10182c" />
      <path d="M-40 150 C160 40 340 20 540 90 C760 168 900 30 1180 70" fill="none" stroke="#3563e9" strokeWidth="42" strokeLinecap="round" strokeOpacity="0.9" />
      <path d="M-20 190 C180 90 360 60 560 130 C780 206 940 90 1240 120" fill="none" stroke="#14b8a6" strokeWidth="22" strokeLinecap="round" strokeOpacity="0.6" />
      <path d="M60 46 C240 120 380 150 560 86 C760 16 920 50 1160 24" fill="none" stroke="#d7e2fb" strokeWidth="14" strokeLinecap="round" strokeOpacity="0.55" />
      <path d="M120 210 C320 140 480 110 680 160 C880 210 1020 180 1200 120" fill="none" stroke="#f0c27a" strokeWidth="8" strokeLinecap="round" strokeOpacity="0.8" />
      <circle cx="250" cy="58" r="54" fill="#3563e9" fillOpacity="0.3" />
      <circle cx="980" cy="150" r="70" fill="#7aa2ff" fillOpacity="0.18" />
      {[
        [120, 28],
        [188, 70],
        [620, 34],
        [740, 22],
        [1088, 48],
        [1148, 86],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill="#ffffff" fillOpacity="0.8" />
      ))}
    </>
  ),
  geometric: (
    <>
      <rect width="1200" height="320" fill="#f4f6fb" />
      <circle cx="310" cy="150" r="108" fill="none" stroke="#14213d" strokeWidth="10" strokeOpacity="0.12" />
      <circle cx="310" cy="150" r="68" fill="none" stroke="#3563e9" strokeWidth="8" strokeOpacity="0.4" />
      <path d="M310 42 A108 108 0 0 1 418 150" fill="none" stroke="#3563e9" strokeWidth="10" strokeLinecap="round" />
      <polygon points="500,210 640,36 800,210" fill="#dbe4fa" />
      <polygon points="575,210 690,68 800,210" fill="#3563e9" fillOpacity="0.18" />
      <polygon points="790,210 960,52 1140,210" fill="#14213d" fillOpacity="0.1" />
      <rect x="900" y="36" width="48" height="48" fill="none" stroke="#14213d" strokeWidth="6" transform="rotate(18 924 60)" strokeOpacity="0.5" />
      <g stroke="#14213d" strokeOpacity="0.1">
        {Array.from({ length: 6 }, (_, index) => (
          <line key={index} x1={72 + index * 22} y1="36" x2={72 + index * 22} y2="146" />
        ))}
        {Array.from({ length: 5 }, (_, index) => (
          <line key={`h-${index}`} x1="72" y1={36 + index * 22} x2="182" y2={36 + index * 22} />
        ))}
      </g>
      <circle cx="990" cy="168" r="5" fill="#3563e9" />
      <circle cx="1024" cy="150" r="3.5" fill="#14213d" fillOpacity="0.45" />
      <circle cx="1052" cy="172" r="3" fill="#3563e9" fillOpacity="0.7" />
      <path d="M0 230 H1200 V320 H0 Z" fill="#e7edf8" />
    </>
  ),
  neutral: (
    <>
      <rect width="1200" height="320" fill="#f3eee6" />
      {Array.from({ length: 8 }, (_, index) => (
        <line key={index} x1="0" y1={22 + index * 16} x2="1200" y2={22 + index * 16} stroke="#14213d" strokeOpacity="0.06" />
      ))}
      <path d="M780 196 C780 130 822 102 868 64" fill="none" stroke="#8a7358" strokeWidth="2.2" />
      <path d="M868 64 C902 28 948 16 986 28 C956 54 916 68 868 64 Z" fill="#c9b292" />
      <path d="M844 104 C808 84 790 48 808 22 C844 40 862 74 844 104 Z" fill="#d8c6aa" />
      <path d="M900 118 C944 96 988 104 1020 140 C972 138 932 132 900 118 Z" fill="#b7a48c" />
      <path d="M836 78 C812 96 804 128 822 150 C846 132 854 104 836 78 Z" fill="#e4d5c0" />
      <circle cx="868" cy="64" r="3.5" fill="#8a7358" />
      <rect x="72" y="52" width="200" height="6" fill="#14213d" fillOpacity="0.16" />
      <rect x="72" y="72" width="110" height="6" fill="#14213d" fillOpacity="0.08" />
      <rect y="214" width="1200" height="106" fill="#e6d9c6" />
    </>
  ),
  colour: (
    <>
      <rect width="1200" height="320" fill="#121a30" />
      <circle cx="230" cy="140" r="108" fill="#3563e9" />
      <circle cx="230" cy="140" r="64" fill="none" stroke="#d7e2fb" strokeWidth="8" strokeOpacity="0.4" />
      <ellipse cx="450" cy="100" rx="108" ry="68" fill="#7aa2ff" fillOpacity="0.8" transform="rotate(-16 450 100)" />
      <circle cx="640" cy="156" r="78" fill="#0f766e" />
      <circle cx="640" cy="156" r="36" fill="#99f6e4" fillOpacity="0.35" />
      <circle cx="900" cy="118" r="96" fill="#f0c27a" />
      <circle cx="900" cy="118" r="124" fill="none" stroke="#ffffff" strokeWidth="7" strokeOpacity="0.25" />
      <circle cx="1048" cy="52" r="16" fill="#ffffff" fillOpacity="0.2" />
      <path d="M400 36 l14 28 h-28 z" fill="#d7e2fb" fillOpacity="0.7" />
      <rect y="230" width="1200" height="90" fill="#0d1426" />
    </>
  ),
  atlas: (
    <>
      <rect width="1200" height="320" fill="#141c2b" />
      <path d="M150 48 C340 8 560 28 700 112 C830 190 720 250 520 236 C280 218 40 140 150 48 Z" fill="none" stroke="#8eacf0" strokeWidth="2" />
      <path d="M220 82 C360 52 530 70 630 132 C720 186 640 226 490 216 C320 204 120 148 220 82 Z" fill="none" stroke="#b9c9f2" strokeWidth="1.6" strokeOpacity="0.8" />
      <path d="M290 114 C390 94 500 108 570 150 C630 186 574 214 470 206 C360 196 220 160 290 114 Z" fill="#3563e9" fillOpacity="0.22" stroke="#e4ecff" strokeWidth="1.4" />
      <path d="M350 140 C410 128 470 140 508 166 C536 186 504 202 448 196 C386 188 308 166 350 140 Z" fill="#f0c27a" />
      <path d="M760 36 C960 12 1120 64 1148 136 C1176 214 1040 252 910 228 C780 204 640 112 760 36 Z" fill="none" stroke="#8eacf0" strokeWidth="1.5" strokeOpacity="0.5" />
      <path d="M840 78 C970 62 1060 100 1074 150 C1088 198 1000 222 918 204 C836 186 760 124 840 78 Z" fill="none" stroke="#c5d2f6" strokeWidth="1.3" strokeOpacity="0.55" />
      <path d="M64 40 H118 M91 14 V66" stroke="#f0c27a" strokeWidth="1.6" />
      <circle cx="91" cy="40" r="3" fill="none" stroke="#f0c27a" strokeWidth="1.3" />
      <circle cx="448" cy="166" r="2.2" fill="#f7f1e4" />
      <circle cx="990" cy="146" r="2" fill="#f7f1e4" fillOpacity="0.75" />
      <rect y="248" width="1200" height="72" fill="#101722" />
    </>
  ),
  organic: (
    <>
      <rect width="1200" height="320" fill="#f7f1e8" />
      <ellipse cx="280" cy="150" rx="220" ry="90" fill="#eadcc9" />
      <ellipse cx="820" cy="110" rx="190" ry="80" fill="#e4d3be" />
      <path d="M20 170 C180 70 300 48 460 110 C620 172 700 200 860 140 C1000 88 1100 100 1240 48" fill="none" stroke="#c4a484" strokeWidth="26" strokeLinecap="round" />
      <path d="M40 196 C200 120 340 108 510 156 C680 204 790 226 980 164 C1100 122 1160 132 1240 100" fill="none" stroke="#a88462" strokeWidth="11" strokeLinecap="round" />
      <path d="M140 64 C280 28 370 56 460 112 C550 168 640 184 800 136" fill="none" stroke="#d8c3a6" strokeWidth="14" strokeLinecap="round" />
      {[
        [300, 112],
        [360, 128],
        [430, 118],
        [700, 118],
        [770, 100],
        [980, 92],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="4" fill="#8a7358" fillOpacity="0.6" />
      ))}
      <rect y="236" width="1200" height="84" fill="#efe4d4" />
    </>
  ),
  monochrome: (
    <>
      <rect width="1200" height="320" fill="#f4f4f2" />
      <rect width="430" height="320" fill="#111111" />
      {[64, 132, 200].map((x) => (
        <line key={x} x1={x} y1="0" x2={x} y2="220" stroke="#ffffff" strokeOpacity="0.16" />
      ))}
      <circle cx="230" cy="112" r="42" fill="none" stroke="#ffffff" strokeWidth="1.5" strokeOpacity="0.6" />
      <circle cx="820" cy="118" r="78" fill="none" stroke="#111111" strokeWidth="10" />
      <circle cx="820" cy="118" r="48" fill="none" stroke="#111111" strokeWidth="2" />
      <path d="M820 40 A78 78 0 0 1 898 118" fill="none" stroke="#111111" strokeWidth="10" />
      <line x1="820" y1="118" x2="886" y2="84" stroke="#111111" strokeWidth="2" />
      <g stroke="#111111" strokeOpacity="0.35">
        {Array.from({ length: 7 }, (_, index) => (
          <line key={index} x1={1000 + index * 12} y1="150" x2={1000 + index * 12} y2="198" />
        ))}
      </g>
      <rect y="228" width="1200" height="92" fill="#e7e7e4" />
    </>
  ),
};
