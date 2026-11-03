/**
 * Rule-pack registry: resolve by id + as-of date. Fails closed when unsupported.
 *
 * Launch scope: Australia only; synthetic demo pack + provisional retail/hospitality.
 * Live pay requires pack.status === "reviewed" (none shipped).
 */

import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import { HOSPITALITY_PROVISIONAL_V1 } from "./hospitality-provisional-v1";
import { RETAIL_PROVISIONAL_V1 } from "./retail-provisional-v1";
import type { ResolvePackInput, VersionedRulePack } from "./types";
import { UnsupportedPayrollCase } from "@/lib/payroll/calc";

const SYNTHETIC_VERSIONED: VersionedRulePack = {
  ...SYNTHETIC_RULE_PACK,
  jurisdiction: "AU",
  instrumentStyle: "synthetic_demo",
  supportedCategories: ["casual", "part_time", "full_time", "salaried_weekly"],
};

const PACKS: readonly VersionedRulePack[] = [SYNTHETIC_VERSIONED, RETAIL_PROVISIONAL_V1, HOSPITALITY_PROVISIONAL_V1];

export function listRulePacks(): readonly VersionedRulePack[] {
  return PACKS;
}

export function getRulePackById(packId: string): VersionedRulePack | undefined {
  return PACKS.find((p) => p.id === packId);
}

/**
 * Resolve a pack for calculation. Throws UnsupportedPayrollCase when the id is
 * unknown or the as-of date falls outside the pack's effective window.
 */
export function resolveRulePack(input: ResolvePackInput): VersionedRulePack {
  const pack = getRulePackById(input.packId);
  if (!pack) {
    throw new UnsupportedPayrollCase(`Unknown rule pack “${input.packId}”. Supported: ${PACKS.map((p) => p.id).join(", ")}.`);
  }
  if (pack.jurisdiction !== "AU") {
    throw new UnsupportedPayrollCase(`Rule pack ${pack.id} jurisdiction ${pack.jurisdiction} is outside launch scope (AU only).`);
  }
  const asOf = input.asOfDate.slice(0, 10);
  if (asOf < pack.effectiveFrom || (pack.effectiveTo && asOf > pack.effectiveTo)) {
    throw new UnsupportedPayrollCase(`Rule pack ${pack.id} does not cover as-of date ${asOf}.`);
  }
  return pack;
}

/** Packs selectable when preparing a demo pay run (always mark synthetic until reviewed). */
export function selectablePayRunPacks(): readonly VersionedRulePack[] {
  return PACKS;
}
