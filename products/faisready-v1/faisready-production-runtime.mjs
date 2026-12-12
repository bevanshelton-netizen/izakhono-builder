import { FaisReadyFulfillment } from "./fulfillment-engine.mjs";
import { PostgresFaisReadyLearnerStore } from "./postgres-learner-store.mjs";
import { FaisReadyMailNotifier } from "./faisready-mail-notifier.mjs";

/**
 * Wires the FAISReady fulfilment service to injected owned PostgreSQL and
 * IZAKHONO Mail API adapters. No connection, credentials or live service is
 * created by importing this module.
 */
export function createFaisReadyProductionRuntime({ db, env = process.env, fetchImpl } = {}) {
  if (!db || typeof db.query !== "function") {
    throw new Error("An authorised durable PostgreSQL pool is required");
  }
  const required = [
    "FAISREADY_ACTIVATION_PEPPER",
    "FAISREADY_EMAIL_RATE_PEPPER",
    "FAISREADY_MAIL_API_URL",
    "FAISREADY_MAIL_API_TOKEN",
    "FAISREADY_MAIL_FROM",
    "FAISREADY_ACTIVATION_URL",
  ];
  const missing = required.filter(key => typeof env?.[key] !== "string" || !env[key].trim());
  if (missing.length) throw new Error(`FAISReady production configuration is incomplete: ${missing.join(", ")}`);

  const store = new PostgresFaisReadyLearnerStore({
    db,
    emailRatePepper: env.FAISREADY_EMAIL_RATE_PEPPER,
  });
  const notifier = new FaisReadyMailNotifier({
    apiUrl: env.FAISREADY_MAIL_API_URL,
    token: env.FAISREADY_MAIL_API_TOKEN,
    from: env.FAISREADY_MAIL_FROM,
    activationUrl: env.FAISREADY_ACTIVATION_URL,
    ...(fetchImpl ? { fetchImpl } : {}),
  });
  const fulfillment = new FaisReadyFulfillment({
    store,
    notifier,
    pepper: env.FAISREADY_ACTIVATION_PEPPER,
  });
  return Object.freeze({ fulfillment, store, notifier });
}
