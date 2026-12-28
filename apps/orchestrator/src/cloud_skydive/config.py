"""Runtime configuration for the Cloud Skydive Singapore orchestrator."""

from __future__ import annotations

import os
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Settings:
    region: str = field(default_factory=lambda: os.getenv("CLOUD_SKYDIVE_REGION", "ap-southeast-1"))
    personal_access_token: str = field(default_factory=lambda: os.getenv("PERSONAL_ACCESS_TOKEN", ""))
    provider_activation_verified: bool = field(
        default_factory=lambda: os.getenv("PROVIDER_ACTIVATION_VERIFIED", "false").lower() == "true"
    )
    inr_per_usd: float = field(default_factory=lambda: float(os.getenv("INR_PER_USD", "92.86")))

    # Framebuffer pinned to 1280x800 (Anthropic computer_toolset_20260801 GA safe)
    sandbox_width: int = field(default_factory=lambda: int(os.getenv("SANDBOX_WIDTH", "1280")))
    sandbox_height: int = field(default_factory=lambda: int(os.getenv("SANDBOX_HEIGHT", "800")))

    # E2B Desktop AP-Southeast-1 lifecycle (override 5m kill default with pause)
    e2b_api_key: str = field(default_factory=lambda: os.getenv("E2B_API_KEY", ""))
    e2b_region: str = field(default_factory=lambda: os.getenv("E2B_REGION", "us-east-1"))
    e2b_template: str = field(default_factory=lambda: os.getenv("E2B_TEMPLATE", "desktop"))
    e2b_timeout_seconds: int = field(default_factory=lambda: int(os.getenv("E2B_SANDBOX_TIMEOUT_SECONDS", "300")))
    e2b_paused_retention_seconds: int = field(
        default_factory=lambda: int(os.getenv("E2B_PAUSED_RETENTION_SECONDS", str(14 * 24 * 60 * 60)))
    )
    e2b_rollover_minute: int = field(default_factory=lambda: int(os.getenv("E2B_ROLLOVER_MINUTE", "55")))
    e2b_orphan_sweep_interval_seconds: int = field(
        default_factory=lambda: int(os.getenv("E2B_ORPHAN_SWEEP_INTERVAL_SECONDS", "900"))
    )

    # Layer A: Real-time multimodal APIs
    openai_api_key: str = field(default_factory=lambda: os.getenv("OPENAI_API_KEY", ""))
    openai_live_model: str = field(default_factory=lambda: os.getenv("OPENAI_LIVE_MODEL", "gpt-live-1.2"))
    openai_live_voice: str = field(default_factory=lambda: os.getenv("OPENAI_LIVE_VOICE", "en-IN-standard"))
    openai_live_idle_standby_seconds: int = field(
        default_factory=lambda: int(os.getenv("OPENAI_LIVE_IDLE_STANDBY_SECONDS", "20"))
    )
    google_api_key: str = field(default_factory=lambda: os.getenv("GOOGLE_API_KEY", ""))
    gemini_live_model: str = field(default_factory=lambda: os.getenv("GEMINI_LIVE_MODEL", "gemini-live-1"))

    # Layer B: Action & grounding models
    anthropic_api_key: str = field(default_factory=lambda: os.getenv("ANTHROPIC_API_KEY", ""))
    anthropic_sonnet_model: str = field(default_factory=lambda: os.getenv("ANTHROPIC_SONNET_MODEL", "claude-sonnet-5-6"))
    anthropic_opus_model: str = field(default_factory=lambda: os.getenv("ANTHROPIC_OPUS_MODEL", "claude-opus-5-6"))
    openai_terra_model: str = field(default_factory=lambda: os.getenv("OPENAI_TERRA_MODEL", "gpt-6.1-terra"))
    openai_router_model: str = field(default_factory=lambda: os.getenv("OPENAI_ROUTER_MODEL", "gpt-6-luna"))
    gemini_fallback_model: str = field(default_factory=lambda: os.getenv("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite"))

    # Mandatory cost-leak protections
    max_steps_per_run: int = field(default_factory=lambda: int(os.getenv("MAX_STEPS_PER_RUN", "25")))
    max_spend_usd_per_run: float = field(
        default_factory=lambda: float(os.getenv("MAX_ESTIMATED_SPEND_USD_PER_RUN", "2.00"))
    )
    context_compaction_ceiling: int = field(
        default_factory=lambda: int(os.getenv("CONTEXT_COMPACTION_TOKEN_CEILING", "180000"))
    )
    max_retained_screenshots: int = field(default_factory=lambda: int(os.getenv("MAX_RETAINED_SCREENSHOTS", "4")))
    monthly_hard_cap_usd: float = field(default_factory=lambda: float(os.getenv("MONTHLY_HARD_CAP_USD", "50.00")))

    # Safety & Auth Vault
    lakera_guard_api_key: str = field(default_factory=lambda: os.getenv("LAKERA_GUARD_API_KEY", ""))
    prompt_guard_endpoint: str = field(default_factory=lambda: os.getenv("PROMPT_GUARD_ENDPOINT", ""))
    auth_vault_master_key_b64: str = field(default_factory=lambda: os.getenv("AUTH_VAULT_MASTER_KEY_B64", ""))
    reviewing_gate_timeout_seconds: int = field(
        default_factory=lambda: int(os.getenv("REVIEWING_GATE_TIMEOUT_SECONDS", "60"))
    )
    allowed_domains: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            d.strip().lower()
            for d in os.getenv("ALLOWED_DOMAINS", "github.com,docs.google.com,notion.so,linear.app,localhost").split(",")
            if d.strip()
        )
    )
    cors_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            o.strip()
            for o in os.getenv("ORCHESTRATOR_CORS_ORIGINS", "http://localhost:3000").split(",")
            if o.strip()
        )
    )


def get_settings() -> Settings:
    return Settings()

