"""PostgreSQL evidence adapter using an owner-injected DB-API connection.

This module never creates a connection, credentials, database, or schema.
The owner runtime provisions the connection and applies the SQL migration.
"""
from __future__ import annotations

import json
from typing import Any, Mapping

from integrations import reject_secrets


class PostgresSentinelStore:
    def __init__(self, connection: Any, *, tenant_id: str):
        if connection is None or not isinstance(tenant_id, str) or not tenant_id.strip():
            raise ValueError("authorized_database_connection_and_tenant_required")
        if not callable(getattr(connection, "cursor", None)):
            raise TypeError("dbapi_connection_required")
        self.connection = connection
        self.tenant_id = tenant_id

    def _execute(self, sql: str, params: tuple):
        cursor = self.connection.cursor()
        try:
            cursor.execute("SELECT set_config('izakhono.tenant_id', %s, true)", (self.tenant_id,))
            cursor.execute(sql, params)
            self.connection.commit()
        except Exception:
            self.connection.rollback()
            raise
        finally:
            close = getattr(cursor, "close", None)
            if callable(close):
                close()

    def append_event(self, record: Mapping[str, Any]) -> None:
        if not isinstance(record, Mapping) or not isinstance(record.get("hash"), str) or not isinstance(record.get("event"), Mapping):
            raise ValueError("invalid_sentinel_event_record")
        event = record["event"]
        reject_secrets(event)
        event_type = event.get("type", "SENTINEL_EVENT")
        if not isinstance(event_type, str) or not event_type.strip() or len(event_type) > 100:
            raise ValueError("invalid_sentinel_event_type")
        self._execute(
            """INSERT INTO sentinel_event_journal
               (tenant_id, event_hash, previous_hash, event_type, recorded_at, event_data)
               VALUES (%s, %s, %s, %s, %s, %s::jsonb)
               ON CONFLICT (tenant_id, event_hash) DO NOTHING""",
            (self.tenant_id, record["hash"], record.get("previous_hash", "GENESIS"), event_type,
             record.get("at"), json.dumps(event, sort_keys=True, separators=(",", ":"))),
        )

    def upsert_node(self, node: Mapping[str, Any]) -> None:
        node_id = node.get("id") if isinstance(node, Mapping) else None
        if node_id not in {"NODE01", "NODE02", "NODE03", "NODE04"}:
            raise ValueError("logical_node_not_allowlisted")
        reject_secrets(node)
        self._execute(
            """INSERT INTO sentinel_node_state (tenant_id, node_id, observed_at, node_data)
               VALUES (%s, %s, now(), %s::jsonb)
               ON CONFLICT (tenant_id, node_id)
               DO UPDATE SET observed_at = EXCLUDED.observed_at, node_data = EXCLUDED.node_data""",
            (self.tenant_id, node_id, json.dumps(dict(node), sort_keys=True, separators=(",", ":"))),
        )
