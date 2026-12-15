export type BillingModel =
  | "FLAT_FEE"
  | "USAGE_BASED"
  | "PER_UNIT"
  | "MINIMUM_SPEND";

export type PriceInput = {
  input: {
    environmentId: string;
    packageId: string;
    pricingModels: PriceModel[];
    pricingType: "CUSTOM" | "FREE" | "PAID";
  };
};

export type Money = {
  amount: number;
  currency: string;
};

export type PriceTier = {
  upTo?: number | null;
  flatPrice?: Money;
  unitPrice?: Money;
};

export type PricePeriod = {
  billingId: string;
  priceGroupPackageBillingId: string;
  billingPeriod: "MONTHLY" | "ANNUALLY";
  price?: Money;
  tiers?: PriceTier[];
};

export type PriceModel = {
  billingCadence: "RECURRING" | "ONE_OFF";
  billingModel: BillingModel;
  featureId?: string;
  tiersMode?: "VOLUME" | "GRADUATED";
  resetPeriod?: "YEAR" | "MONTH" | "WEEK" | "DAY" | "HOUR";
  yearlyResetPeriodConfiguration?: { accordingTo: "SubscriptionStart" };
  pricePeriods: PricePeriod[];
};

export type PriceResponse = {
  data?: {
    setPackagePricing?: {
      packageId: string;
      pricingType: string;
    };
  };
  errors?: unknown;
};
