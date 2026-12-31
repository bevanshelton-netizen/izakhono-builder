"""Per-agent credential issuance and replay-resistant report authentication."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import stat
import threading
import time
from pathlib import Path

NONCE_RE = re.compile(r"^[A-Za-z0-9_-]{20,100}$")


class AgentCredentialStore:
    """Stores only token hashes; persists replay nonces across service restarts."""

    def __init__(self, directory: str | Path, *, clock=time.time, max_skew_seconds=300):
        self.directory = Path(directory)
        if self.directory.is_symlink():
            raise ValueError("agent_security_directory_must_not_be_symlink")
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        if self.directory.is_symlink() or not self.directory.is_dir():
            raise ValueError("agent_security_directory_invalid")
        os.chmod(self.directory, 0o700)
        self.credentials_file = self.directory / "agent-credentials.json"
        self.nonces_file = self.directory / "agent-nonces.json"
        self.clock = clock
        self.max_skew_seconds = max_skew_seconds
        self.lock = threading.RLock()

    def _read(self, path):
        if not path.exists():
            return {}
        if path.is_symlink() or not path.is_file():
            raise ValueError("agent_security_state_unavailable")
        metadata = path.stat()
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_size > 1_000_000 or metadata.st_mode & 0o077:
            raise ValueError("agent_security_state_unavailable")
        value = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(value, dict):
            raise ValueError("agent_security_state_invalid")
        return value

    def _write(self, path, value):
        temporary = path.with_suffix(path.suffix + ".tmp")
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0), 0o600)
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                json.dump(value, stream, sort_keys=True, separators=(",", ":"))
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
            os.chmod(path, 0o600)
        finally:
            try:
                temporary.unlink()
            except FileNotFoundError:
                pass

    def enroll(self, node_id: str) -> tuple[str, str]:
        if node_id not in {"NODE01", "NODE02", "NODE03", "NODE04"}:
            raise ValueError("logical_node_not_allowlisted")
        token = secrets.token_urlsafe(48)
        credential_id = "agent_" + secrets.token_hex(12)
        digest = hashlib.sha256(token.encode()).hexdigest()
        with self.lock:
            records = self._read(self.credentials_file)
            records[node_id] = {"credential_id": credential_id, "token_sha256": digest, "issued_at": int(self.clock()), "revoked": False}
            self._write(self.credentials_file, records)
        return credential_id, token

    def revoke(self, node_id: str) -> bool:
        with self.lock:
            records = self._read(self.credentials_file)
            record = records.get(node_id)
            if not isinstance(record, dict):
                return False
            record["revoked"] = True
            record["revoked_at"] = int(self.clock())
            self._write(self.credentials_file, records)
            return True

    def verify(self, node_id: str, token: str, body: bytes, timestamp: str, nonce: str, signature: str) -> bool:
        if node_id not in {"NODE01", "NODE02", "NODE03", "NODE04"}:
            return False
        if not isinstance(timestamp, str) or not timestamp.isdigit() or len(timestamp) > 12:
            return False
        now = int(self.clock())
        if abs(now - int(timestamp)) > self.max_skew_seconds or not isinstance(nonce, str) or not NONCE_RE.fullmatch(nonce):
            return False
        if not isinstance(token, str) or len(token) < 32:
            return False
        with self.lock:
            records = self._read(self.credentials_file)
            record = records.get(node_id, {})
            if not isinstance(record, dict):
                return False
            expected_digest = record.get("token_sha256", "")
            if not isinstance(expected_digest, str) or not re.fullmatch(r"[0-9a-f]{64}", expected_digest):
                return False
            if not isinstance(record.get("revoked"), bool):
                return False
            candidate = hashlib.sha256(token.encode()).hexdigest()
            if record["revoked"] or not hmac.compare_digest(candidate, expected_digest):
                return False
            canonical = timestamp.encode() + b"\n" + nonce.encode() + b"\n" + body
            expected_signature = hmac.new(token.encode(), canonical, hashlib.sha256).hexdigest()
            if not isinstance(signature, str) or not hmac.compare_digest(signature, expected_signature):
                return False
            replay = self._read(self.nonces_file)
            node_nonces = replay.get(node_id, {})
            if not isinstance(node_nonces, dict):
                return False
            if any(
                not isinstance(key, str)
                or not NONCE_RE.fullmatch(key)
                or isinstance(expiry, bool)
                or not isinstance(expiry, int)
                for key, expiry in node_nonces.items()
            ):
                return False
            node_nonces = {key: expiry for key, expiry in node_nonces.items() if expiry >= now}
            if nonce in node_nonces:
                return False
            node_nonces[nonce] = now + self.max_skew_seconds
            replay[node_id] = node_nonces
            self._write(self.nonces_file, replay)
            return True


def sign_request(token: str, body: bytes, *, timestamp: str, nonce: str) -> str:
    canonical = timestamp.encode() + b"\n" + nonce.encode() + b"\n" + body
    return hmac.new(token.encode(), canonical, hashlib.sha256).hexdigest()
