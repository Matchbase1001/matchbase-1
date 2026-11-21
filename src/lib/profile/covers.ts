import { COVER_PRESET_IDS, type CoverPresetId } from "@/lib/domain/types";

export const COVER_PRESETS: { id: CoverPresetId; label: string }[] = [
  { id: "architectural", label: "Architectural" },
  { id: "coastal", label: "Coastal" },
  { id: "nature", label: "Nature" },
  { id: "gradient", label: "Gradient" },
  { id: "geometric", label: "Geometric" },
  { id: "neutral", label: "Neutral" },
  { id: "colour", label: "Colour" },
  { id: "urban", label: "Urban" },
  { id: "organic", label: "Organic" },
  { id: "monochrome", label: "Monochrome" },
];

export function isCoverPreset(value: string): value is CoverPresetId {
  return (COVER_PRESET_IDS as readonly string[]).includes(value);
}
