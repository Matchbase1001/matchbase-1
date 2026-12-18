// Renders the app icon, splash and favicon from the Matchbase mark (same geometry as
// src/app/icon.svg and src/components/brand/logo.tsx). Uses sharp from the web app's
// node_modules so the mobile project doesn't need it as a dependency.
// Usage: node scripts/generate-assets.mjs   (from mobile/)
import { Buffer } from "node:buffer";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.resolve(here, "../../package.json"));
const sharp = require("sharp");
const out = (name) => path.resolve(here, "../assets", name);

const BLUE = "#0A6BF0";
const TEAL = "#25CEAF";
const OVERLAP = "#073475";
const LEFT = "M6 34 15 17 24 31.5";
const RIGHT = "M24 31.5 33 17 42 34";
const stroke = 'fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"';

function mark({ blue = BLUE, teal = TEAL, overlap = OVERLAP } = {}) {
  return `
    <mask id="overlap" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="40">
      <path d="${RIGHT}" ${stroke} stroke="#FFFFFF"/>
    </mask>
    <circle cx="14.5" cy="6" r="5.2" fill="${blue}"/>
    <circle cx="34" cy="5.9" r="5.6" fill="${teal}"/>
    <path d="${LEFT}" ${stroke} stroke="${blue}"/>
    <path d="${RIGHT}" ${stroke} stroke="${teal}"/>
    <path d="${LEFT}" ${stroke} stroke="${overlap}" mask="url(#overlap)"/>`;
}

/** Mark centred on a square canvas. `scale` is the mark width as a share of the canvas. */
function svg({ size, scale, background, colors }) {
  const markWidth = 48;
  const s = (size * scale) / markWidth;
  const tx = (size - markWidth * s) / 2;
  const ty = (size - 40 * s) / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : ""}
    <g transform="translate(${tx} ${ty}) scale(${s})">${mark(colors)}</g>
  </svg>`);
}

const jobs = [
  // iOS app icon: opaque, square (iOS applies the corner mask). Same proportions as icon.svg (mark ≈ 72% wide).
  { file: "icon.png", size: 1024, scale: 0.72, background: "#FFFFFF", opaque: true },
  // Splash: transparent mark over the configured background colour.
  { file: "splash-icon.png", size: 1024, scale: 0.9 },
  { file: "favicon.png", size: 48, scale: 0.8, background: "#FFFFFF", opaque: true },
  // Android adaptive icon layers (content kept inside the 66% safe zone).
  { file: "android-icon-foreground.png", size: 1024, scale: 0.5 },
  { file: "android-icon-background.png", size: 1024, scale: 0, background: "#FFFFFF", opaque: true },
  { file: "android-icon-monochrome.png", size: 1024, scale: 0.5, colors: { blue: "#000000", teal: "#000000", overlap: "#000000" } },
];

for (const job of jobs) {
  let img = sharp(svg(job));
  if (job.opaque) img = img.flatten({ background: job.background }).removeAlpha();
  await img.png().toFile(out(job.file));
  const meta = await sharp(out(job.file)).metadata();
  console.log(`${job.file}: ${meta.width}x${meta.height}, alpha=${meta.hasAlpha}`);
}
