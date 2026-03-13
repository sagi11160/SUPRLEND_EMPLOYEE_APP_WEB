import type { SettingsPayload } from "@/types/domain";
import { DEFAULT_SETTINGS } from "./default-settings";

export type SettingsPatch = Partial<{
  [K in keyof SettingsPayload]: Partial<SettingsPayload[K]>;
}>;

export interface SettingsResolutionInput {
  global: SettingsPatch | null;
  perShift: SettingsPatch | null;
  perFacilityPerShift: SettingsPatch | null;
}

export interface ResolvedSettingsResult {
  effective: SettingsPayload;
  sourceMap: Record<string, "DEFAULT" | "GLOBAL" | "PER_SHIFT" | "PER_FACILITY_PER_SHIFT">;
}

function cloneDefaults(): SettingsPayload {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as SettingsPayload;
}

function applyPatch(target: SettingsPayload, patch: SettingsPatch, source: string, sourceMap: Record<string, string>) {
  for (const [sectionKey, sectionValue] of Object.entries(patch)) {
    if (!sectionValue) continue;
    const section = sectionKey as keyof SettingsPayload;
    const targetSection = target[section] as unknown as Record<string, unknown> | undefined;
    if (!targetSection || typeof targetSection !== "object") continue; // Skip unknown sections
    const entries = Object.entries(sectionValue as Record<string, unknown>);
    Object.assign(targetSection, sectionValue as unknown as Record<string, unknown>);
    for (const [field] of entries) {
      sourceMap[`${section}.${field}`] = source;
    }
  }
}

/**
 * Precedence:
 * DEFAULT < GLOBAL < PER_SHIFT < PER_FACILITY_PER_SHIFT
 */
export function resolveSettings(input: SettingsResolutionInput): ResolvedSettingsResult {
  const effective = cloneDefaults();
  const sourceMap: Record<string, string> = {};

  for (const section of Object.keys(effective) as Array<keyof SettingsPayload>) {
    const sectionObject = effective[section] as unknown as Record<string, unknown>;
    for (const key of Object.keys(sectionObject)) {
      sourceMap[`${section}.${key}`] = "DEFAULT";
    }
  }

  if (input.global) {
    applyPatch(effective, input.global, "GLOBAL", sourceMap);
  }
  if (input.perShift) {
    applyPatch(effective, input.perShift, "PER_SHIFT", sourceMap);
  }
  if (input.perFacilityPerShift) {
    applyPatch(effective, input.perFacilityPerShift, "PER_FACILITY_PER_SHIFT", sourceMap);
  }

  return {
    effective,
    sourceMap: sourceMap as Record<
      string,
      "DEFAULT" | "GLOBAL" | "PER_SHIFT" | "PER_FACILITY_PER_SHIFT"
    >
  };
}
