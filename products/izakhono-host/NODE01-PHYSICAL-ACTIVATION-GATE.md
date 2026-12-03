# NODE01 Software Runtime — Execution Environment Activation Gate

## Purpose

This gate verifies a separately managed execution environment before it is bound to and permitted to execute IZAKHONO NODE01 software.

**NODE01 IS SOFTWARE. NODE01 IS NOT PHYSICAL INFRASTRUCTURE.**

The machine, VM or container host on which the software runs is an independently managed, replaceable execution environment. It must never be renamed or identified as NODE01.

## Required evidence

Run the approved procedures on the actual, identified and owner-authorized execution host, using its real infrastructure locator:

```bash
./NODE-PREFLIGHT.sh
./NODE01-ACTIVATE.sh
./NODE-COMPLIANCE.sh
```

`NODE01-ACTIVATE.sh` is the repository's activation entry point. It runs preflight, bootstraps the owned runtime and executes the compliance gate. It is a state-changing operation: do not run it until the target host, configuration, cost and change plan have been approved. Do not run it on a CI runner, unidentified workstation or production machine without explicit authorization.

Record the execution environment locator separately from the logical software identity in the runtime-binding record. The binding must identify NODE01 as `software-runtime`, set `runtime_host_is_separate: true`, and use a real host locator—not a placeholder.

## Public acceptance evidence

Independently verify:

- public IPv4 reachability
- public IPv6 reachability where configured
- TCP 80/443 reachability
- DNS delegation and resolution
- trusted HTTPS certificate
- customer hostname resolution
- owned runtime content
- backup/restore readiness
- FORTRESS controls
- mail transport readiness before mailbox activation

Local activation and a healthy local endpoint do not prove public availability or production acceptance.

## Promotion rule

No deployment is marked LIVE merely because the repository contains activation scripts, a software identity record, a container image, or a successful CI run. Promotion requires current execution-environment binding and independent machine-side and public-side evidence.

## Customer handoff

Customer provisioning proceeds only after independent acceptance of content, DNS, HTTPS, mail transport and real mail delivery. No customer secrets, SMTP credentials, private keys or API tokens belong in this repository.
