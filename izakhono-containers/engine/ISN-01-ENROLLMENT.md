# ISN-01 — First IZAKHONO Engine Node Enrollment

This is the controlled first-node proof for IZAKHONO Containers / IZAKHONO Engine.

## Safety rule

Do **not** install the persistent agent until preflight is fully green.

## 1. Get the feature branch onto ISN-01

```bash
git fetch origin
git checkout feature/izakhono-containers
cd izakhono-containers/engine
```

## 2. Set the control plane URL

```bash
export IZ_CONTROL_URL="https://CONTROL-PLANE-DNS-NAME"
```

For remote nodes, use an HTTPS control-plane endpoint with a valid certificate. Plain HTTP is accepted only for loopback development. Do not expose port 8080 publicly.

## 3. Run read-only preflight

```bash
chmod +x isn01-preflight.sh
./isn01-preflight.sh
```

Expected result:

```text
RESULT: ISN-01 is ready for IZAKHONO Engine enrollment.
```

## 4. Create an enrollment secret

Generate a random token on the control-plane machine:

```bash
openssl rand -hex 32
```

Set the same value in both places.

Control plane:

```bash
export IZ_NODE_ENROLL_TOKEN="<generated-token>"
node server.js
```

ISN-01:

```bash
export IZ_NODE_ENROLL_TOKEN="<generated-token>"
export IZ_NODE_NAME="ISN-01"
export IZ_NODE_REGION="Johannesburg"
```

## 5. Verify registration manually before installing systemd

Run the agent in the foreground:

```bash
node agent.js
```

On first enrollment, the control plane returns a unique node credential. The agent saves it to `~/.config/izakhono-engine/node-credential` with owner-only directory/file permissions. The enrollment token is used only for registration; subsequent heartbeats and workload requests use the individual node credential. Keep the credential file private and back it up only through an approved encrypted process.

Then check the control plane using the operator token:

```bash
curl -fsS "$IZ_CONTROL_URL/api/nodes" -H "x-iz-admin-token: $IZ_ADMIN_TOKEN"
```

ISN-01 should appear online with a recent heartbeat. Stop the foreground agent with Ctrl+C after proof.

## 6. Only after manual proof, install the persistent service

```bash
sudo -E ./install-agent.sh
```

Verify:

```bash
systemctl status izakhono-engine-agent --no-pager
journalctl -u izakhono-engine-agent -n 100 --no-pager
```

## 7. First workload

Use a disposable low-risk image first, not Allegro or KORA.

```bash
curl -X POST "$IZ_CONTROL_URL/api/deployments" \
  -H "content-type: application/json" \
  -d '{"app":"engine-proof","image":"nginx:alpine","node":"ISN-01","port":8088}'
```

Then verify on ISN-01:

```bash
docker ps
curl -I http://127.0.0.1:8088
```

## Credential rotation

Credential rotation is an operator-controlled action using `POST /api/nodes/ISN-01/rotate-credential` with the `x-iz-admin-token` header. The response returns the replacement credential once; the old credential is immediately revoked. Securely replace the node credential file before restarting the agent. The shared enrollment token cannot take over an already-enrolled node. Do not share node credentials between machines.

## Production-readiness boundary

A successful first workload proves node enrollment, heartbeat, scheduler dispatch, image pull, container start, and status reporting.

It does **not yet** prove public-production readiness. Before production traffic, add TLS/mTLS, authenticated registry, persistent metadata, ingress, health-based rollback, secret injection, logs/metrics, and backups.
