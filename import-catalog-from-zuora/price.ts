import type {
  BillingModel,
  PriceInput,
  PriceModel,
  PriceTier,
} from "./types/price.js";

import { environmentId, isDryRun } from "./arguments.js";
import { getPackageDraftId, removeBillingPeriodFromName } from "./package.js";
import { getTiersForPeriod, getVolumePlanConfig } from "./volume-config.js";
import { queryFeatureId } from "./graphql/queries";
import { ZuoraPlan, ZuoraPrice } from "./types/integration.js";
import { Package, PackagePrice } from "./types/package.js";
import { createPriceMutation } from "./graphql/mutations";

export function getDiscountPercentage(zuoraPlan: ZuoraPlan) {
  const discountCharge = zuoraPlan.prices.find(
    (price) => `${price.chargeModel}`.toLowerCase() === "discount_percentage"
  );
  if (!discountCharge) {
    return 0;
  }
  return discountCharge.discountPercent || 0;
}

// Stigg's billingProducts query doesn't expose Zuora tiers, so they come from
// the --volumeConfig file, keyed by the plan name without its billing period.
function getVolumePriceModel(
  zuoraPrice: ZuoraPrice,
  zuoraPlan: ZuoraPlan,
  discountPercentage: number
): PriceModel {
  const planName = removeBillingPeriodFromName(zuoraPlan.name);
  const volumeConfig = getVolumePlanConfig(planName);
  if (!volumeConfig) {
    throw new Error(
      `Zuora plan "${zuoraPlan.name}" has a volume charge (${zuoraPrice.id}) but no entry for "${planName}" in the volume config. Pass --volumeConfig=<file> with its tiers.`
    );
  }
  if (discountPercentage > 0) {
    throw new Error(
      `Zuora plan "${zuoraPlan.name}" combines a volume charge with a percentage discount, which isn't supported.`
    );
  }

  return {
    billingCadence: "RECURRING",
    billingModel: "PER_UNIT",
    featureId: volumeConfig.featureId,
    tiersMode: "VOLUME",
    resetPeriod: volumeConfig.resetPeriod,
    ...(volumeConfig.resetPeriod === "YEAR" && {
      yearlyResetPeriodConfiguration: { accordingTo: "SubscriptionStart" },
    }),
    pricePeriods: [
      {
        priceGroupPackageBillingId: zuoraPlan.id,
        billingId: zuoraPrice.id,
        billingPeriod: zuoraPrice.billingPeriod,
        tiers: getTiersForPeriod(volumeConfig, zuoraPrice.billingPeriod).map((tier) => ({
          upTo: tier.upTo,
          flatPrice: { amount: tier.flatPrice, currency: "USD" },
        })),
      },
    ],
  };
}

function getPriceModel(
  zuoraPrice: ZuoraPrice,
  zuoraPlan: ZuoraPlan
): PriceModel | null {
  const discountPercentage = getDiscountPercentage(zuoraPlan);
  const discountedAmount =
    (zuoraPrice.amount || 0) * (1 - discountPercentage / 100);

  const { billingPeriod } = zuoraPrice;
  let billingModel: BillingModel;
  const chargeModel = zuoraPrice.chargeModel.toLowerCase();
  if (chargeModel === "volume") {
    return getVolumePriceModel(zuoraPrice, zuoraPlan, discountPercentage);
  }
  if (chargeModel === "flat_fee") {
    billingModel = "FLAT_FEE";
  } else if (chargeModel === "per_unit") {
    billingModel = "FLAT_FEE";
    console.log(
      `Importing per_unit price for "${zuoraPlan.name}" as FLAT_FEE (amount: ${zuoraPrice.amount}).`
    );
  } else {
    console.log(
      "Skipping price creation. Unsupported charge model:",
      zuoraPrice.chargeModel
    );
    return null;
  }

  return {
    billingCadence: "RECURRING",
    billingModel,
    pricePeriods: [
      {
        priceGroupPackageBillingId: zuoraPlan.id,
        billingId: zuoraPrice.id,
        billingPeriod,
        price: {
          amount: discountedAmount,
          currency: "USD",
        },
      },
    ],
  };
}

function getPriceInput(zuoraPlan: ZuoraPlan, stiggPlanId: string) {
  const priceModels = zuoraPlan.prices
    .map((price) => getPriceModel(price, zuoraPlan))
    .filter((pm) => pm !== null) as PriceModel[];

  const groupedPriceModels = groupPriceModels(priceModels);

  const priceInput: PriceInput = {
    input: {
      environmentId,
      packageId: stiggPlanId!,
      pricingModels: groupedPriceModels,
      pricingType: "PAID",
    },
  };
  return priceInput;
}

function tiersMatch(existingPrice: PackagePrice, tiers: PriceTier[]): boolean {
  const existingTiers = existingPrice.tiers ?? [];
  return (
    existingTiers.length === tiers.length &&
    tiers.every((tier, index) => {
      const existing = existingTiers[index];
      return (
        existing.upTo === (tier.upTo ?? null) &&
        (existing.flatPrice?.amount ?? null) ===
          (tier.flatPrice?.amount ?? null) &&
        (existing.unitPrice?.amount ?? null) ===
          (tier.unitPrice?.amount ?? null)
      );
    })
  );
}

export function shouldSetNewPrice(priceInput: PriceInput, aPackage: Package) {
  const existingPrices: PackagePrice[] = aPackage.prices;
  if (priceInput.input.pricingModels.length === 0) {
    console.log(
      `No valid price models to set for package Ref Id: ${aPackage.refId}, skipping price update.`
    );
    return false;
  }
  if (!existingPrices || existingPrices.length === 0) {
    return true;
  }
  for (const priceInputModel of priceInput.input.pricingModels) {
    for (const billingModel of priceInputModel.pricePeriods) {
      const matchingExistingPrice = existingPrices.find(
        (existingPrice) =>
          existingPrice.billingId === billingModel.billingId &&
          existingPrice.billingPeriod === billingModel.billingPeriod &&
          existingPrice.billingModel === priceInputModel.billingModel &&
          existingPrice.billingCadence === priceInputModel.billingCadence &&
          (billingModel.tiers
            ? existingPrice.tiersMode === priceInputModel.tiersMode &&
              tiersMatch(existingPrice, billingModel.tiers)
            : existingPrice.price?.amount === billingModel.price?.amount)
      );
      if (!matchingExistingPrice) {
        return true;
      }
    }
  }
  console.log(
    `Price with same models already exists for package Ref Id: ${aPackage.refId}, skipping price update.`
  );
  return false;
}

function groupPriceInputs(priceInputs: PriceInput[]): PriceInput {
  if (priceInputs.length === 0) {
    return null;
  }
  const priceModels = priceInputs.flatMap((pi) => pi.input.pricingModels);
  const groupedModels = groupPriceModels(priceModels);
  const groupedPriceInput: PriceInput = priceInputs[0];
  groupedPriceInput.input.pricingModels = groupedModels;

  return groupedPriceInput;
}

function groupPriceModels(priceModels: PriceModel[]): PriceModel[] {
  const groupedModels: PriceModel[] = [];
  for (const priceModel of priceModels) {
    const index = groupedModels.findIndex(
      (pm) =>
        pm.billingModel === priceModel.billingModel &&
        pm.billingCadence === priceModel.billingCadence &&
        pm.featureId === priceModel.featureId &&
        pm.tiersMode === priceModel.tiersMode
    );
    if (index !== -1) {
      groupedModels[index].pricePeriods.push(...priceModel.pricePeriods);
    } else {
      groupedModels.push(priceModel);
    }
  }
  return groupedModels;
}

export async function createPrices(zuoraPlans: ZuoraPlan[], aPackage: Package) {
  const priceInputs = zuoraPlans
    .map((zuoraPlan) => getPriceInput(zuoraPlan, aPackage.id))
    .filter((pi) => pi !== null) as PriceInput[];

  const groupedPriceInput = groupPriceInputs(priceInputs);

  for (const pricingModel of groupedPriceInput?.input.pricingModels ?? []) {
    if (pricingModel.featureId) {
      pricingModel.featureId = await queryFeatureId(pricingModel.featureId);
    }
  }

  if (!shouldSetNewPrice(groupedPriceInput, aPackage)) {
    return;
  }

  if (isDryRun) {
    console.log(
      `[Dry Run]: would set PRICE with next input\n`,
      JSON.stringify(groupedPriceInput, null, 2),
      "\n"
    );
    return;
  }

  let draftId = await getPackageDraftId(aPackage);
  aPackage.draftId = draftId;
  groupedPriceInput.input.packageId = draftId!;

  const priceCreateResponse = await createPriceMutation(groupedPriceInput);
  if (priceCreateResponse.errors) {
    console.error(
      "Failed to create price input:",
      JSON.stringify(groupedPriceInput, null, 2)
    );
    throw new Error(
      `Failed to create price in Stigg for the plan: ${
        aPackage.id
      }, Errors: ${JSON.stringify(priceCreateResponse.errors)}`
    );
  }
  console.log(
    `Created price for plan ID: ${aPackage.id}, Price type: ${priceCreateResponse.data?.setPackagePricing?.pricingType}`
  );
}
