import type { RecoveryRecord } from "./execution-recovery";
import { ProviderObservationRegistry } from "./provider-observation";
import {
  createOwnedNodeObservationAdapter,
  HttpOwnedNodeObservationClient,
} from "./owned-node-observation";
import {
  createMetricoolObservationAdapter,
  HttpMetricoolObservationClient,
} from "./metricool-observation";

export interface ProductionProviderObservationEnvironment {
  IZAKHONO_OWNED_NODE_OBSERVATION_ENDPOINT?: string;
  IZAKHONO_OWNED_NODE_OBSERVATION_TOKEN?: string;
  METRICOOL_OBSERVATION_ENDPOINT?: string;
  METRICOOL_OBSERVATION_TOKEN?: string;
}

function required(env: ProductionProviderObservationEnvironment, key: keyof ProductionProviderObservationEnvironment): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is required for production provider observation`);
  return value;
}

function optionalMetricoolConfiguration(env: ProductionProviderObservationEnvironment): { endpoint: string; token: string } | undefined {
  const endpoint = env.METRICOOL_OBSERVATION_ENDPOINT?.trim() ?? "";
  const token = env.METRICOOL_OBSERVATION_TOKEN?.trim() ?? "";
  if (Boolean(endpoint) !== Boolean(token)) {
    throw new Error("METRICOOL_OBSERVATION_ENDPOINT and METRICOOL_OBSERVATION_TOKEN must be configured together");
  }
  return endpoint && token ? { endpoint, token } : undefined;
}

export function createProductionProviderObservationRegistry(
  env: ProductionProviderObservationEnvironment = process.env,
  fetchImpl: typeof fetch = fetch,
): ProviderObservationRegistry {
  const ownedEndpoint = required(env, "IZAKHONO_OWNED_NODE_OBSERVATION_ENDPOINT");
  const ownedToken = required(env, "IZAKHONO_OWNED_NODE_OBSERVATION_TOKEN");

  const registry = new ProviderObservationRegistry();
  registry.register(createOwnedNodeObservationAdapter(new HttpOwnedNodeObservationClient({
    endpoint: ownedEndpoint,
    token: ownedToken,
    fetchImpl,
  })));

  const metricool = optionalMetricoolConfiguration(env);
  if (metricool) {
    registry.register(createMetricoolObservationAdapter(new HttpMetricoolObservationClient({
      endpoint: metricool.endpoint,
      token: metricool.token,
      fetchImpl,
    })));
  }
  return registry;
}

export function assertProductionProviderObservationConfiguration(
  env: ProductionProviderObservationEnvironment = process.env,
): void {
  required(env, "IZAKHONO_OWNED_NODE_OBSERVATION_ENDPOINT");
  required(env, "IZAKHONO_OWNED_NODE_OBSERVATION_TOKEN");
  optionalMetricoolConfiguration(env);
}

export type ProductionProviderObservationAdapterKind = RecoveryRecord["receipt"]["adapter"];
