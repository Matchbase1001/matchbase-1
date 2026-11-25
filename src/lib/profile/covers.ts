import { COVER_PRESET_IDS, type CoverPresetId } from "@/lib/domain/types";

export const COVER_PRESETS: { id: CoverPresetId; label: string }[] = [
  { id: "dusk", label: "Dusk" },
  { id: "coastal", label: "Coastal" },
  { id: "nature", label: "Grove" },
  { id: "gradient", label: "Aurora" },
  { id: "geometric", label: "Lattice" },
  { id: "neutral", label: "Linen" },
  { id: "colour", label: "Prism" },
  { id: "atlas", label: "Atlas" },
  { id: "organic", label: "Drift" },
  { id: "monochrome", label: "Ink" },
];

const LEGACY_COVER_IDS: Record<string, CoverPresetId> = {
  architectural: "dusk",
  urban: "atlas",
};

export function isCoverPreset(value: string): value is CoverPresetId {
  return (COVER_PRESET_IDS as readonly string[]).includes(value);
}

/** Maps a stored preset, including the retired Architectural and Urban covers. */
export function coerceCoverPreset(value: string): CoverPresetId | undefined {
  if (isCoverPreset(value)) return value;
  return LEGACY_COVER_IDS[value];
}
