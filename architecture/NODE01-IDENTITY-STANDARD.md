# IZAKHONO SYSTEM ARCHITECTURE STANDARD
## NODE01 identity — mandatory, system-wide

**NODE01 IS SOFTWARE. NODE01 IS NOT PHYSICAL INFRASTRUCTURE.**

NODE01 is the persistent logical identity of the IZAKHONO software node: its software runtime, control-plane identity, execution logic and governed capabilities. NODE01 is not a physical or virtual machine, server, computer, laptop, hardware device, network appliance, cloud instance, container host or hostname.

## Required architecture

- **NODE01 software identity:** the stable logical identity of the software. It exists independently of any execution provider or infrastructure resource.
- **IZAKHONO HOST:** the software infrastructure/control plane that provisions, binds, supervises, updates, monitors, backs up, restores and retires approved execution environments for workloads.
- **Execution environment:** a replaceable runtime substrate managed through HOST. It may be containerised, virtualised, distributed, cloud-based, or another owner-approved execution service. It is not NODE01.
- **Runtime binding:** a separately stored, explicit association between the NODE01 software identity and an approved HOST execution target. A binding is configuration, not identity.
- **Workload:** an application or service deployed under HOST governance. NAV is one such workload.

No physical machine is inherently required to define NODE01. HOST may use an approved managed execution provider; provider selection and credentials are deployment configuration, not NODE01 identity.

## Mandatory invariants

1. NODE01 always means software identity.
2. Never assign NODE01 as a hostname, server name, VM name, container-host name, machine ID or cloud-resource ID.
3. Keep `logical_node_id` and `runtime_target_id` in separate fields. They must never be interchangeable or equal.
4. Replacing, migrating, scaling, suspending or losing an execution environment must not change NODE01's identity.
5. HOST owns the execution lifecycle. Provider-specific implementation stays behind a trusted, server-side adapter.
6. Browser or customer workload requests cannot choose arbitrary providers, endpoints, commands, entrypoints, credentials, image sources or host configuration.
7. An unconfigured, unapproved, unhealthy or unverifiable runtime binding fails closed. It must not be represented as deployed or live.
8. Production activation requires verified immutable release identity, runtime health, required workload/data acceptance, persistence, tested backup/restore, and separately approved edge/DNS/TLS evidence.
9. No infrastructure spend, provider enrollment, credential creation, public DNS/TLS change or production activation occurs without explicit owner approval.
10. This standard takes precedence over older wording anywhere in the IZAKHONO system.

## Canonical vocabulary

- `logical_node_id: NODE01` — stable software identity.
- `identity_type: software-runtime` — identifies the kind of entity.
- `runtime_target_id` — opaque HOST binding to a separately managed execution environment.
- `runtime_host_is_separate: true` — explicit declaration that the execution environment is not NODE01.
- `public_live: false` — default until the complete activation evidence gate passes.

## Required language

Use: “HOST runs NODE01 software in an approved, separately managed execution environment.”

Do not call NODE01 a machine, server, computer, VM, hardware asset or hostname. Do not ask the owner to provide a physical NODE01 machine.

## Scope

This standard applies to every IZAKHONO company system, product, repository, service, agent, workflow, environment, integration and future project. Product-specific documentation may explain implementation details but may not weaken or redefine this identity rule.
