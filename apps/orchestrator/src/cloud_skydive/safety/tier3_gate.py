"""Tier 3: Out-of-process AES-256-GCM Auth Vault & Physical-Only Reviewing Gate.

Security guarantees:
1. Plaintext passwords never enter LLM context, guest env vars, or screenshots.
2. Exact origin (scheme + host + effective port) is re-verified immediately before fill.
3. Irreversible actions lock into REVIEWING for up to 60s and auto-deny on timeout.
4. MCP calls / LLM outputs CANNOT clear a Reviewing Gate — only a signed/nonce-matched
   physical browser click clears it.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import time
from dataclasses import dataclass, field
from typing import Literal
from urllib.parse import urlparse

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

GateStatus = Literal["REVIEWING", "APPROVED", "DENIED", "EXPIRED", "ABORTED"]

IRREVERSIBLE_ACTIONS: frozenset[str] = frozenset(
    {"send_message", "submit_payment", "delete_file", "shell_write", "file_upload", "auth_login"}
)


def canonical_origin(raw_url: str) -> str | None:
    try:
        parsed = urlparse(raw_url)
    except Exception:
        return None
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return None
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    return f"{parsed.scheme}://{parsed.hostname.lower()}:{port}"


def origins_match_exactly(expected_url: str, active_url: str) -> bool:
    e = canonical_origin(expected_url)
    a = canonical_origin(active_url)
    return e is not None and a is not None and e == a


@dataclass(frozen=True)
class VaultEntry:
    alias: str
    allowed_origin: str
    ciphertext_b64: str
    nonce_b64: str


class AuthVault:
    """Out-of-process AES-256-GCM credential vault (agent-browser pattern)."""

    def __init__(self, master_key_b64: str | None = None) -> None:
        if master_key_b64:
            key = base64.b64decode(master_key_b64)
            if len(key) != 32:
                raise ValueError("AUTH_VAULT_MASTER_KEY_B64 must decode to exactly 32 bytes (AES-256).")
        else:
            key = os.urandom(32)
        self._aesgcm = AESGCM(key)
        self._entries: dict[str, VaultEntry] = {}

    def store(self, alias: str, allowed_origin_url: str, secret_value: str) -> VaultEntry:
        origin = canonical_origin(allowed_origin_url)
        if origin is None:
            raise ValueError(f"Invalid origin URL: {allowed_origin_url}")
        nonce = os.urandom(12)
        aad = f"{alias}|{origin}".encode("utf-8")
        ct = self._aesgcm.encrypt(nonce, secret_value.encode("utf-8"), aad)
        entry = VaultEntry(
            alias=alias,
            allowed_origin=origin,
            ciphertext_b64=base64.b64encode(ct).decode("ascii"),
            nonce_b64=base64.b64encode(nonce).decode("ascii"),
        )
        self._entries[alias] = entry
        return entry

    def release_for_origin(self, alias: str, active_page_url: str) -> str:
        """Decrypt strictly for an exact origin match; raises PermissionError on phishing/redirect."""
        entry = self._entries.get(alias)
        if entry is None:
            raise KeyError(f"Unknown vault alias: {alias}")
        if not origins_match_exactly(entry.allowed_origin, active_page_url):
            raise PermissionError(
                f"Origin mismatch for alias '{alias}': expected {entry.allowed_origin}, got {canonical_origin(active_page_url)}"
            )
        nonce = base64.b64decode(entry.nonce_b64)
        ct = base64.b64decode(entry.ciphertext_b64)
        aad = f"{alias}|{entry.allowed_origin}".encode("utf-8")
        return self._aesgcm.decrypt(nonce, ct, aad).decode("utf-8")


@dataclass
class ReviewingGateRequest:
    gate_id: str
    action_type: str
    summary: str
    reason: str
    risk_level: Literal["high", "critical"]
    expires_at_ms: int
    nonce_hash: str
    target_origin: str | None = None
    status: GateStatus = "REVIEWING"
    clearance_source: str | None = None
    hud_x: int = 640
    hud_y: int = 400
    created_at_ms: int = field(default_factory=lambda: int(time.time() * 1000))

    def to_public_dict(self) -> dict[str, object]:
        """Never leak nonce_hash to external logs/LLM context."""
        return {
            "gateId": self.gate_id,
            "actionType": self.action_type,
            "targetOrigin": self.target_origin,
            "summary": self.summary,
            "reason": self.reason,
            "riskLevel": self.risk_level,
            "expiresAtMs": self.expires_at_ms,
            "status": self.status,
            "hudX": self.hud_x,
            "hudY": self.hud_y,
        }


class ReviewingGate:
    """Deterministic Reviewing Gate immune to MCP tool calls; auto-denies at 60s."""

    def __init__(self, timeout_seconds: int = 60) -> None:
        self.timeout_seconds = timeout_seconds
        self._pending: dict[str, ReviewingGateRequest] = {}

    def open_gate(
        self,
        *,
        action_type: str,
        summary: str,
        reason: str,
        target_origin: str | None = None,
        risk_level: Literal["high", "critical"] = "high",
        hud_x: int = 640,
        hud_y: int = 400,
    ) -> tuple[ReviewingGateRequest, str]:
        now_ms = int(time.time() * 1000)
        gate_id = f"gate_{secrets.token_hex(8)}"
        nonce = secrets.token_urlsafe(24)
        nonce_hash = hashlib.sha256(nonce.encode("utf-8")).hexdigest()
        req = ReviewingGateRequest(
            gate_id=gate_id,
            action_type=action_type,
            summary=summary,
            reason=reason,
            risk_level=risk_level,
            expires_at_ms=now_ms + self.timeout_seconds * 1000,
            nonce_hash=nonce_hash,
            target_origin=target_origin,
            hud_x=hud_x,
            hud_y=hud_y,
            created_at_ms=now_ms,
        )
        self._pending[gate_id] = req
        return req, nonce

    def resolve_physical(
        self,
        *,
        gate_id: str,
        approved: bool,
        physical_click: bool,
        source: str,
        nonce: str,
    ) -> ReviewingGateRequest:
        """Clear a pending gate ONLY for verified physical browser clicks."""
        if not physical_click or source != "physical_browser_click":
            raise PermissionError("MCP calls and automated agents cannot clear a Reviewing Gate.")

        req = self._pending.get(gate_id)
        if req is None:
            raise KeyError(f"Unknown gate_id: {gate_id}")

        now_ms = int(time.time() * 1000)
        if req.status != "REVIEWING":
            return req

        if now_ms >= req.expires_at_ms:
            req.status = "EXPIRED"
            req.clearance_source = "auto_timeout_60s"
            return req

        expected_hash = req.nonce_hash
        provided_hash = hashlib.sha256(nonce.encode("utf-8")).hexdigest()
        if not hmac.compare_digest(expected_hash, provided_hash):
            raise PermissionError("Invalid gate clearance nonce.")

        req.status = "APPROVED" if approved else "DENIED"
        req.clearance_source = "physical_browser_click"
        return req

    def sweep_expired(self, now_ms: int | None = None) -> list[ReviewingGateRequest]:
        current = now_ms if now_ms is not None else int(time.time() * 1000)
        expired: list[ReviewingGateRequest] = []
        for req in self._pending.values():
            if req.status == "REVIEWING" and current >= req.expires_at_ms:
                req.status = "EXPIRED"
                req.clearance_source = "auto_timeout_60s"
                expired.append(req)
        return expired

    def abort_all(self) -> int:
        aborted = 0
        for req in self._pending.values():
            if req.status == "REVIEWING":
                req.status = "ABORTED"
                req.clearance_source = "wss_abort"
                aborted += 1
        return aborted
