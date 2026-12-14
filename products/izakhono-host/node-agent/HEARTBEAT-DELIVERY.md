# NODE Heartbeat Delivery

This adds authenticated HTTPS delivery to the existing local heartbeat runner without changing its payload contract.

## Sender configuration

Set these values in the root-controlled /etc/izakhono/node.env file on an approved NODE host:

    IZAKHONO_NODE_ID=NODE01
    IZAKHONO_NODE_BINDING_ID=<owner-approved-binding-id>
    IZAKHONO_HEARTBEAT_RECEIVER_URL=https://<approved-control-plane-host>
    IZAKHONO_HEARTBEAT_HMAC_SECRET=<at-least-32-random-bytes>
    IZAKHONO_HEARTBEAT_COMMAND=/usr/bin/node /opt/izakhono/products/izakhono-host/node-agent/heartbeat-send.mjs

Keep the environment file root-owned and mode 0640 or stricter. Never commit credentials. The sender refuses non-HTTPS endpoints and secrets shorter than 32 bytes.

## Receiver configuration

Configure IZAKHONO_HEARTBEAT_HMAC_SECRET, IZAKHONO_NODE_BINDINGS_FILE and IZAKHONO_HEARTBEAT_AUDIT_FILE on the control-plane host. Bindings must include the logical NODE ID, unique binding ID, independently verified provider resource ID and APPROVED status. Keep every example or unverified binding at PENDING.

## Test

Run the dependency-free integration suite with:

    node --test products/izakhono-host/node-agent/tests/heartbeat-receiver.test.mjs

The suite starts a temporary loopback receiver and checks health, valid signed acceptance and audit, replay rejection, invalid signature, unapproved binding and stale payload rejection. It creates only temporary local files and makes no external requests.

## Delivery semantics and limitations

The existing heartbeat-runner invokes the sender with JSON on stdin. The sender signs the timestamp, nonce, logical NODE ID, binding ID and exact body bytes with HMAC-SHA256, then sends them over HTTPS. The receiver validates freshness, nonce uniqueness, signature, approved binding and payload shape before appending an audit record.

A local heartbeat is not a control-plane heartbeat. A successful HTTP 202 acknowledgement proves receiver acceptance, not production certification or deployment authority. Nonce replay memory is process-local; multi-instance and restart-safe deployments require a shared durable TTL store. Production use additionally requires approved TLS edge, rate limiting, durable audit retention, key rotation, monitoring and backup.
