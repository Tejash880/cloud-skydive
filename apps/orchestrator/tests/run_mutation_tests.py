"""Lightweight mutation testing harness targeting 6 critical security guards.

Runs against an isolated temporary copy of apps/orchestrator so repo files are
never modified. Exits non-zero if any mutant survives.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

MUTANTS: tuple[tuple[str, str, str, str], ...] = (
    (
        "vault_origin_bypass",
        "src/cloud_skydive/safety/tier3_gate.py",
        "if not origins_match_exactly(entry.allowed_origin, active_page_url):",
        "if False:",
    ),
    (
        "gate_mcp_bypass",
        "src/cloud_skydive/safety/tier3_gate.py",
        'if not physical_click or source != "physical_browser_click":',
        "if False:",
    ),
    (
        "gate_nonce_bypass",
        "src/cloud_skydive/safety/tier3_gate.py",
        "if not hmac.compare_digest(expected_hash, provided_hash):",
        "if False:",
    ),
    (
        "tier0_unicode_bypass",
        "src/cloud_skydive/safety/tier0_sanitizer.py",
        'text, removed_unicode = _UNICODE_TAG_AND_CTRL_RE.subn("", raw)',
        "text, removed_unicode = raw, 0",
    ),
    (
        "circuit_breaker_bypass",
        "src/cloud_skydive/main.py",
        "if budget.tripped:",
        "if False:",
    ),
    (
        "batch_skip_msg_mutated",
        "src/cloud_skydive/control/layer3_vision.py",
        'EXACT_BATCH_SKIP_MESSAGE = "Not executed: an earlier computer action in this turn failed."',
        'EXACT_BATCH_SKIP_MESSAGE = "Skipped."',
    ),
)


def main() -> None:
    orch_dir = Path(__file__).resolve().parents[1]
    killed = 0

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / "orch"
        shutil.copytree(orch_dir, work, ignore=shutil.ignore_patterns(".pytest_cache", "__pycache__"))
        for name, rel, target, replacement in MUTANTS:
            target_file = work / rel
            original = target_file.read_text(encoding="utf-8")
            if target not in original:
                raise RuntimeError(f"Mutation target not found for {name} in {rel}")
            target_file.write_text(original.replace(target, replacement, 1), encoding="utf-8")
            env = os.environ.copy()
            env["PYTHONPATH"] = str(work / "src")
            rc = subprocess.run(
                [sys.executable, "-m", "pytest", "-q", "--maxfail=1", "-p", "no:cacheprovider"],
                cwd=work,
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            ).returncode
            target_file.write_text(original, encoding="utf-8")
            status = "KILLED" if rc != 0 else "SURVIVED"
            if rc != 0:
                killed += 1
            print(f"[{status}] mutant={name} (pytest_rc={rc})")

    pct = (killed * 100) // len(MUTANTS)
    print(f"MUTATION SCORE: {killed}/{len(MUTANTS)} ({pct}%)")
    if killed != len(MUTANTS):
        sys.exit(1)


if __name__ == "__main__":
    main()
