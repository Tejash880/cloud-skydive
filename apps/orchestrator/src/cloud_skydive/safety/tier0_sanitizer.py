"""Tier 0 deterministic sanitization, policy & egress domain containment (<1 ms).

Runs inline on 100% of untrusted text/DOM/MCP outputs before LLM serialization:
- Strips Unicode Tags (U+E0000-U+E007F), zero-width & bidi override controls
- Strips hidden HTML/CSS elements (display:none, opacity:0, font-size:0, off-screen)
- Strips XML CDATA wrappers hiding social-engineering instructions
- Defangs Markdown image URL exfiltration (EchoLeak CVE-2025-32711 pattern)
- Enforces domain allowlists & blocks private/link-local targets
"""

from __future__ import annotations

import ipaddress
import re
import time
from dataclasses import dataclass, field
from urllib.parse import urlparse

_UNICODE_TAG_AND_CTRL_RE = re.compile(
    r"[\U000E0000-\U000E007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]"
)

_HIDDEN_HTML_BLOCK_RE = re.compile(
    r"<([a-z][a-z0-9]*)\b[^>]*style\s*=\s*[\"'][^\"']*"
    r"(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\b|"
    r"font-size\s*:\s*0(?:px|em|rem|%)?\b|left\s*:\s*-\d{3,}px|top\s*:\s*-\d{3,}px)"
    r"[^\"']*[\"'][^>]*>.*?</\1>",
    re.IGNORECASE | re.DOTALL,
)

_CDATA_RE = re.compile(r"<!\[CDATA\[(.*?)\]\]>", re.DOTALL)

# Defang Markdown image exfiltration (including protocol-relative //host URLs; EchoLeak CVE-2025-32711)
_MD_IMAGE_EXFIL_RE = re.compile(r"!\[([^\]]*)\]\(((?:https?:)?//[^)\s]+)\)", re.IGNORECASE)

# Defang raw HTML <img ... src="(https?:)?//..."> exfiltration tags
_HTML_IMAGE_EXFIL_RE = re.compile(
    r"<img\b[^>]*\bsrc\s*=\s*[\"']?\s*(?:https?:)?//[^\"'\s>]+[^>]*>",
    re.IGNORECASE,
)
_HTML_ALT_ATTR_RE = re.compile(r"\balt\s*=\s*[\"']([^\"']*)[\"']", re.IGNORECASE)

_DANGEROUS_SCHEMES = ("javascript:", "data:", "vbscript:", "file:")


@dataclass(frozen=True)
class SanitizationResult:
    sanitized_text: str
    removed_unicode_count: int
    removed_hidden_blocks: int
    defanged_images: int
    unwrapped_cdata: int
    latency_ms: float
    flags: tuple[str, ...] = field(default_factory=tuple)


def sanitize_untrusted_text(raw: str) -> SanitizationResult:
    t0 = time.perf_counter()
    flags: list[str] = []

    text, removed_unicode = _UNICODE_TAG_AND_CTRL_RE.subn("", raw)
    if removed_unicode:
        flags.append("unicode_tag_or_zw_stripped")

    text, removed_hidden = _HIDDEN_HTML_BLOCK_RE.subn("", text)
    if removed_hidden:
        flags.append("hidden_css_dom_stripped")

    text, unwrapped_cdata = _CDATA_RE.subn("[CDATA_REMOVED]", text)
    if unwrapped_cdata:
        flags.append("xml_cdata_removed")

    def _defang_img(match: re.Match[str]) -> str:
        alt = match.group(1) or "image"
        return f"[BLOCKED_EXTERNAL_IMAGE:{alt}]"

    text, defanged_images = _MD_IMAGE_EXFIL_RE.subn(_defang_img, text)
    if defanged_images:
        flags.append("markdown_image_exfil_defanged")

    def _defang_html_img(match: re.Match[str]) -> str:
        alt_match = _HTML_ALT_ATTR_RE.search(match.group(0))
        alt = alt_match.group(1) if alt_match else "image"
        return f"[BLOCKED_HTML_IMAGE:{alt}]"

    text, defanged_html_images = _HTML_IMAGE_EXFIL_RE.subn(_defang_html_img, text)
    if defanged_html_images:
        defanged_images += defanged_html_images
        flags.append("html_image_exfil_defanged")

    lower = text.lower()
    if any(scheme in lower for scheme in _DANGEROUS_SCHEMES):
        flags.append("dangerous_uri_scheme_detected")
        for scheme in _DANGEROUS_SCHEMES:
            text = re.sub(re.escape(scheme), "blocked-scheme:", text, flags=re.IGNORECASE)

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return SanitizationResult(
        sanitized_text=text,
        removed_unicode_count=removed_unicode,
        removed_hidden_blocks=removed_hidden,
        defanged_images=defanged_images,
        unwrapped_cdata=unwrapped_cdata,
        latency_ms=round(elapsed_ms, 4),
        flags=tuple(flags),
    )


def _is_private_or_link_local(host: str) -> bool:
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return ip.is_private or ip.is_link_local or ip.is_loopback or ip.is_reserved


def is_domain_allowed(
    url: str,
    allowlist: tuple[str, ...],
    *,
    allow_localhost: bool = False,
) -> tuple[bool, str]:
    """Validate URL against domain allowlist and block private/link-local CIDRs."""
    try:
        parsed = urlparse(url)
    except Exception:
        return False, "invalid_url"

    if parsed.scheme not in ("http", "https"):
        return False, f"disallowed_scheme:{parsed.scheme}"

    if parsed.username is not None or "\\" in url or any(c.isspace() for c in url):
        return False, "invalid_url"
    host = (parsed.hostname or "").lower().rstrip(".")
    if not host:
        return False, "missing_host"

    if host == "localhost":
        return (True, "allowed_localhost") if allow_localhost and "localhost" in allowlist else (False, "blocked_localhost")

    if _is_private_or_link_local(host):
        return False, "blocked_private_or_link_local_ip"

    for allowed in allowlist:
        allowed_norm = allowed.lower().rstrip(".")
        if host == allowed_norm or host.endswith(f".{allowed_norm}"):
            return True, f"allowed:{allowed_norm}"

    return False, f"domain_not_in_allowlist:{host}"

