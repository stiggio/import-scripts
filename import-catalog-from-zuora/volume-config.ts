import { readFileSync } from "node:fs";

import { volumeConfigPath } from "./arguments.js";
import type { PriceModel } from "./types/price.js";

export type VolumeTierConfig = {
  upTo: number;
  flatPrice: number;
};

type BillingPeriod = "MONTHLY" | "ANNUALLY";

export type VolumePlanConfig = {
  featureId: string;
  resetPeriod: NonNullable<PriceModel["resetPeriod"]>;
  // Prices are per billing period, so monthly and annual charges have their
  // own lists. A single array is shorthand for identical lists.
  tiers: VolumeTierConfig[] | Record<BillingPeriod, VolumeTierConfig[]>;
};

// Keyed by the plan name without its billing period, e.g. "Example Plan"
// for the Zuora rate plans "Example Plan - Monthly" / "Example Plan - Annual".
export type VolumeConfig = Record<string, VolumePlanConfig>;

const RESET_PERIODS = ["YEAR", "MONTH", "WEEK", "DAY", "HOUR"];

let cachedConfig: VolumeConfig | undefined;

export function validateVolumeConfig(config: VolumeConfig): void {
  for (const [planName, planConfig] of Object.entries(config)) {
    const context = `Volume pricing config for "${planName}"`;
    if (!planConfig.featureId) {
      throw new Error(`${context}: featureId is required`);
    }
    if (!RESET_PERIODS.includes(planConfig.resetPeriod)) {
      throw new Error(
        `${context}: resetPeriod must be one of ${RESET_PERIODS.join(", ")}`
      );
    }
    const tierLists = Array.isArray(planConfig.tiers)
      ? { "tiers": planConfig.tiers }
      : planConfig.tiers;
    if (!tierLists || Object.keys(tierLists).length === 0) {
      throw new Error(`${context}: tiers must not be empty`);
    }
    if (!Array.isArray(planConfig.tiers)) {
      for (const period of ["MONTHLY", "ANNUALLY"]) {
        if (!(period in tierLists)) {
          throw new Error(`${context}: tiers is missing ${period}`);
        }
      }
    }
    for (const [listName, tiers] of Object.entries(tierLists)) {
      validateTiers(`${context} (${listName})`, tiers);
    }
  }
}

function validateTiers(context: string, tiers: VolumeTierConfig[]): void {
  if (!tiers?.length) {
    throw new Error(`${context}: tiers must not be empty`);
  }
  let previousUpTo = 0;
  for (const tier of tiers) {
    if (!(tier.upTo > previousUpTo)) {
      throw new Error(
        `${context}: tier upTo values must be increasing, got ${tier.upTo} after ${previousUpTo}`
      );
    }
    if (typeof tier.flatPrice !== "number" || tier.flatPrice < 0) {
      throw new Error(
        `${context}: tier upTo ${tier.upTo} needs a non-negative flatPrice`
      );
    }
    previousUpTo = tier.upTo;
  }
}

export function getTiersForPeriod(
  planConfig: VolumePlanConfig,
  billingPeriod: BillingPeriod
): VolumeTierConfig[] {
  return Array.isArray(planConfig.tiers)
    ? planConfig.tiers
    : planConfig.tiers[billingPeriod];
}

function loadVolumeConfig(): VolumeConfig {
  if (cachedConfig) {
    return cachedConfig;
  }
  if (!volumeConfigPath) {
    cachedConfig = {};
    return cachedConfig;
  }
  const config = JSON.parse(readFileSync(volumeConfigPath, "utf-8"));
  validateVolumeConfig(config);
  cachedConfig = config as VolumeConfig;
  return cachedConfig;
}

// Stripping the billing period from "Plan 1 - Annual" leaves a dangling " -",
// so both sides are compared without leading/trailing dashes and whitespace.
function normalizePlanName(planName: string): string {
  return planName.replace(/^[\s-]+|[\s-]+$/g, "");
}

export function getVolumePlanConfig(
  planName: string
): VolumePlanConfig | undefined {
  const target = normalizePlanName(planName);
  const entry = Object.entries(loadVolumeConfig()).find(
    ([name]) => normalizePlanName(name) === target
  );
  return entry?.[1];
}
