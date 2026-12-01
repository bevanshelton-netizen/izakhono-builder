# IZAKHONO HOST — Read-only execution-host inventory

## Purpose

`HOST-INVENTORY.sh` collects a factual snapshot from a Linux execution host before any NODE role is bound to it. It is an inspection aid, not a provisioning tool or a certification authority.

## Run

From the checked-out `products/izakhono-host` directory:

```bash
bash ./HOST-INVENTORY.sh
```

The script writes its report to standard output. Redirect it to a local file only when the operator deliberately chooses a secure destination:

```bash
bash ./HOST-INVENTORY.sh > host-inventory.txt
```

## What it observes

- Linux distribution, kernel, architecture and hostname
- logical CPU count and installed memory
- filesystem capacity for root, `/opt` and `/var/lib`
- local global IPv4/IPv6 addresses and default IPv4 route
- listening TCP/UDP sockets
- Docker client, daemon reachability, server version, running-container count and Compose availability

It does not read `.env`, print credentials, contact an external endpoint, install software, change firewall rules, edit DNS, start or stop containers, or write files unless the operator redirects standard output.

## Mandatory interpretation

The report deliberately does not attest:

- ownership of the physical or virtual resource;
- IZAKHONO's administrative authority over it;
- dedicated or guaranteed capacity;
- public Internet reachability, DNS delegation or TLS;
- firewall correctness, tenant isolation or FORTRESS authorization;
- backup integrity or restore capability;
- production readiness or approval.

Those require separate evidence and an approved execution-host binding. NODE01 remains a logical software identity, never the physical or virtual host.

Treat the output as operational metadata. Keep it private and redact identifiers and network details before sharing.
