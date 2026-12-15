import dotenv from "dotenv";
import yargs from "yargs";

dotenv.config();

const argv = yargs(process.argv.slice(2))
  .option("environmentId", {
    type: "string",
    describe: "Stigg Environment ID",
    demandOption: false,
  })
  .option("zuoraProductIds", {
    type: "string",
    describe: "Zuora Product IDs",
    demandOption: false,
  })
  .option("volumeConfig", {
    type: "string",
    describe: "Path to a JSON file with tiers for Zuora volume charges",
    demandOption: false,
  })
  .option("dryRun", {
    type: "boolean",
    describe: "Dry Run Mode",
    demandOption: false,
  })
  .option("publish", {
    type: "boolean",
    describe: "Publish Mode",
    demandOption: false,
  })
  .option("update", {
    type: "boolean",
    describe: "Update Mode",
    demandOption: false,
  })
  .parseSync();

const BASE_URL: string = process.env.BASE_URL || "https://api.stigg.io/graphql";
const X_API_KEY = process.env.X_API_KEY || "";
const environmentId = argv.environmentId || process.env.ENVIRONMENT_ID || "";
const zuoraProductIds =
  argv.zuoraProductIds || process.env.ZUORA_PRODUCT_IDS || "";
const volumeConfigPath =
  argv.volumeConfig || process.env.VOLUME_CONFIG || undefined;
const isDryRun =
  argv.dryRun !== undefined ? argv.dryRun : process.env.DRY_RUN === "true";

const publishMode =
  argv.publish !== undefined ? argv.publish : process.env.PUBLISH === "true";

const updateMode =
  argv.update !== undefined ? argv.update : process.env.UPDATE === "true";

if (!X_API_KEY) {
  throw new Error("X_API_KEY is not defined, please set it in .env file");
}
if (!environmentId) {
  throw new Error(
    "ENVIRONMENT_ID is not defined, please set it in .env file or pass as argument --environmentId"
  );
}
if (!zuoraProductIds) {
  throw new Error(
    "ZUORA_PRODUCT_IDS is not defined, please set it in .env file or pass as argument --zuoraProductIds"
  );
}

export {
  BASE_URL,
  X_API_KEY,
  environmentId,
  zuoraProductIds,
  volumeConfigPath,
  isDryRun,
  publishMode,
  updateMode,
};
