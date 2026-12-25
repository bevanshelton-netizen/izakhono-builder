# IZAKHONO HOST CLOUD — Provider Adapter Contract v1

## Purpose

Keep IZAKHONO customer APIs independent from any upstream cloud provider. Provider-specific names and IDs are stored only inside the adapter boundary.

## Canonical resource record

```ts
type CloudResource = {
  id: string;                    // IZAKHONO-generated stable ID
  tenantId: string;
  projectId: string;
  kind: "compute.instance" | "storage.volume" | "network.private";
  name: string;
  regionId: string;              // IZAKHONO region catalogue ID
  state: "requested" | "queued" | "provisioning" | "running" |
         "stopped" | "deleting" | "deleted" | "error" | "unknown";
  provider: string;              // internal adapter key
  providerResourceId?: string;   // private; never a customer identity
  runtimeHost?: string;          // verified execution locator, if applicable
  createdAt: string;
  updatedAt: string;
  labels: Record<string, string>;
};
```

## Compute adapter

```ts
interface ComputeProvider {
  listRegions(): Promise<ProviderRegion[]>;
  listSizes(regionId?: string): Promise<ProviderSize[]>;
  listImages(): Promise<ProviderImage[]>;
  listInstances(): Promise<ProviderInstance[]>;
  getInstance(providerResourceId: string): Promise<ProviderInstance>;
  createInstance(input: CreateInstanceInput, idempotencyKey: string): Promise<ProviderInstance>;
  powerOn(providerResourceId: string): Promise<ProviderInstance>;
  powerOff(providerResourceId: string): Promise<ProviderInstance>;
  reboot(providerResourceId: string): Promise<ProviderInstance>;
  deleteInstance(providerResourceId: string): Promise<void>;
}
```

## Adapter rules

- Adapter methods return normalized IZAKHONO domain objects, not raw provider payloads.
- Provider exceptions are mapped to typed errors: authentication, quota, capacity, validation, conflict, rate-limit, timeout and unknown.
- Mutations require idempotency keys and are safe to retry where provider semantics permit.
- The adapter never decides IZAKHONO retail pricing or tenant permissions.
- The adapter never receives browser-originated credentials.
- All raw provider responses are scrubbed before audit/log storage.
- Provider account secrets are retrieved from the FORTRESS-controlled secret store at execution time.
- Reconciliation compares desired state with provider observed state and records drift.
- Deletion is two-step: IZAKHONO approval then provider action.
- An adapter must pass the same contract test suite before being enabled.

## Cost normalization

Each provider size record must include:
- provider adapter key and provider SKU;
- normalized vCPU, RAM, disk and network characteristics;
- region and availability metadata;
- hourly and monthly upstream price;
- currency, tax inclusion/exclusion and retrieval timestamp;
- bandwidth and IPv4/IPv6 charges where applicable;
- backup, snapshot, storage and traffic charges where applicable.

No resource may be created if cost data is missing, stale or ambiguous.

## Provider-neutral region catalogue

IZAKHONO region IDs are stable product identifiers (for example `za-jhb-1` only when an actual Johannesburg capacity zone is contracted and verified). A provider region slug is private adapter metadata and may change without changing the customer resource ID.

## Runtime binding

A software identity such as NODE01 is linked to a resource only through a separate verified runtime-binding record. Provider instance IDs must never be used as software identity.
