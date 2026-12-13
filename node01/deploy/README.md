# NODE01-SW: owned Linux runtime deployment

This deployment target is an IZAKHONO-owned or otherwise explicitly authorised
Linux server. NODE01 remains software; it is not tied to a laptop, workstation,
cloud brand or physical host identity.

## What this package provides

- Rootless Podman build and systemd Quadlet service.
- Non-root container process using the existing NODE01 Dockerfile.
- Read-only container filesystem, dropped Linux capabilities, no-new-privileges,
  bounded memory/process count and a persistent named data volume.
- No published host ports. The node initiates outbound HTTPS to the existing
  IZAKHONO ONE Edge Function endpoint.
- Separate local administrator token and per-node agent token.
- A separate credential-connection script that reads the agent token silently
  and writes it only to a mode-600 local environment file.

## Requirements

- Linux server with systemd and rootless Podman configured for the runtime user.
- Node.js is not required on the host; it runs inside the OCI image.
- Outbound HTTPS and DNS access to the configured IZAKHONO ONE endpoint.
- Persistent storage for the Podman named volume node01-data.

## Install

Run as the dedicated, non-root NODE01 service account from a checkout of this
repository:

~~~bash
cd node01
bash deploy/install-owned-node.sh
~~~

The script builds the existing runtime image and installs a rootless Quadlet.
It does not open an inbound management port, provision a cloud account, alter
DNS, or purchase infrastructure.

For boot-time startup after logout, an administrator may need to enable user
lingering for the dedicated service account:

~~~bash
sudo loginctl enable-linger RUNTIME_USER
~~~

## Connect to IZAKHONO ONE

Open the [IZAKHONO ONE Owner Command Centre](https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api?command_centre=1)
and sign in with the authorised owner account. Complete the required owner and
FORTRESS checks.

Register the execution node with:
- Suggested node ID: node01-sw-prod-za-01
- Environment: production
- Runtime version: 0.2.0

The registration workflow issues a dedicated one-time agent token and displays
it once. Copy it directly into the masked connection script below. Do not put
the token in chat, Git, command-line arguments or logs.
3. On the server, run:

~~~bash
cd node01
bash deploy/connect-owned-node.sh
~~~

The token is entered in a masked prompt; do not paste it into chat, shell
arguments, Git, issue trackers or logs. The script stores it in the protected
runtime environment file and restarts the service.

After the service starts, return to the Owner Command Centre, verify that the
node has a fresh healthy heartbeat, and complete the explicit owner security
attestation against the actual runtime configuration. The attestation is
labelled owner-attested, not independently verified. The node must report
healthy and security-ready before the control plane will release jobs to it.

## Verify

~~~bash
bash deploy/verify-owned-node.sh
~~~

This verifies the local container health and confirms no host ports are
published. A fresh heartbeat must still be confirmed in the Owner Command
Centre before remote job execution is considered connected. The owner security
attestation is an operational gate, not independent security certification.

## Security and operating boundaries

- Never run the runtime as root or expose its local control API directly.
- Never reuse the local administrator token as the node-agent token.
- The remote agent only accepts the task allowlist implemented in NODE01-SW.
- No arbitrary shell, remote shell, model-generated scripts or root execution.
- Back up the node01-data Podman volume using the approved IZAKHONO backup
  process and test restoration before production workloads.
- This package does not create a physical server. It makes the existing
  software runtime deployable to an authorised IZAKHONO-owned Linux host.
