"""Four-tier safety cascade defending against OWASP LLM01:2026 & ASI01:2026."""

from .tier0_sanitizer import SanitizationResult, sanitize_untrusted_text, is_domain_allowed
from .tier1_classifier import ClassificationResult, PromptInjectionClassifier
from .tier2_provenance import TaggedChunk, build_camel_envelope, DecisionsEscalator
from .tier3_gate import (
    AuthVault,
    GateStatus,
    ReviewingGate,
    ReviewingGateRequest,
    VaultEntry,
    canonical_origin,
    origins_match_exactly,
)

__all__ = [
    "SanitizationResult",
    "sanitize_untrusted_text",
    "is_domain_allowed",
    "ClassificationResult",
    "PromptInjectionClassifier",
    "TaggedChunk",
    "build_camel_envelope",
    "DecisionsEscalator",
    "AuthVault",
    "GateStatus",
    "ReviewingGate",
    "ReviewingGateRequest",
    "VaultEntry",
    "canonical_origin",
    "origins_match_exactly",
]
