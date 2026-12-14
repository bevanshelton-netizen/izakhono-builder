# NODE Heartbeat Delivery

This adds authenticated HTTPS delivery to the existing local heartbeat runner without changing its payload contract.

## Sender configuration

Set these values in the root-controlled /etc/izakhono/node.env file on an approved NODE host:

    IZAKHONO_NODE_ID=NODE01
    IZAKHONO_NODE_BINDING_ID=<owner-approved-binding-id>
    IZAKHONO_HEARTBEAT_RECEIVER_URL=https://<approved-control-plane-host>
    IZAKHONO_HEARTBEAT_HMAC_SECRET=<same-high-entropy-secret-as-receiver>
    IZAKHONO_HEARTBEAT_COMMAND=/usr/bin/node /opt/izakhono/products/izakhono-host/node-agent/heartbeat-send.mjs

Keep the environment file root-owned and mode 0640 or stricter. Never commit credentials.

## Receiver configuration

Configure IZAKHONO_HEARTBEAT_HMAC_SECRET, IZAKHONO_NODE_BINDINGS_FILE and IZAKHONO_HEARTBEAT_AUDIT_FILE on the control-plane host.

The binding registry must identify the logical NODE, binding ID and independently verified provider resource ID. It remains PENDING until owner authority and host preflight have been verified. Approval must follow the authorised operations process.

## Delivery semantics

The existing heartbeat-runner invokes the sender with JSON on stdin. The sender signs the exact bytes with HMAC-SHA256 and sends them over HTTPS. The receiver validates freshness, nonce uniqueness, signature, approved binding and payload shape before appending an audit record.

A local heartbeat is not a control-plane heartbeat. A successful HTTP 202 acknowledgement proves receiver acceptance, not production certification or deployment authority.
