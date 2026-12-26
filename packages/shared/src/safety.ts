import type { IrreversibleActionType } from "./protocol.js";

export const IRREVERSIBLE_ACTIONS: ReadonlySet<IrreversibleActionType> = new Set([
  "send_message",
  "submit_payment",
  "delete_file",
  "shell_write",
  "file_upload",
  "auth_login",
]);

export function isIrreversibleAction(action: string): action is IrreversibleActionType {
  return IRREVERSIBLE_ACTIONS.has(action as IrreversibleActionType);
}

/**
 * Exact origin canonicalization (scheme + host + effective port) used by
 * the out-of-process AES-256-GCM Auth Vault before filling any credential field.
 */
export function canonicalOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const effectivePort =
      parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}:${effectivePort}`;
  } catch {
    return null;
  }
}

export function originsMatchExactly(expectedUrl: string, activeUrl: string): boolean {
  const expected = canonicalOrigin(expectedUrl);
  const active = canonicalOrigin(activeUrl);
  return expected !== null && active !== null && expected === active;
}

const UNICODE_TAG_AND_ZW_REGEX = /[\u{E0000}-\u{E007F}\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu;

/**
 * Lightweight client-side mirror of Tier 0 invisible-Unicode stripping (<1ms).
 * Full HTML/CSS & Markdown image exfiltration stripping runs on the Singapore orchestrator.
 */
export function stripInvisibleUnicode(input: string): { sanitized: string; removedCount: number } {
  let removedCount = 0;
  const sanitized = input.replace(UNICODE_TAG_AND_ZW_REGEX, () => {
    removedCount += 1;
    return "";
  });
  return { sanitized, removedCount };
}
