"use client";

import { useEffect } from "react";

/**
 * Prevents orphaned E2B billing when the user closes or backgrounds the browser tab.
 * Uses a keepalive request so personal authorization reaches the orchestrator.
 */
export function useSessionLifecycle(sessionId: string | null, enabled: boolean, accessToken: string, onHidden: () => void): void {
  useEffect(() => {
    if (!enabled || !sessionId) return;

    const sendPause = () => {
      onHidden();
      const payload = JSON.stringify({ sessionId });
      void fetch("/api/session/pause", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: payload,
        keepalive: true,
      }).catch(() => undefined);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        sendPause();
      }
    };

    window.addEventListener("beforeunload", sendPause);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", sendPause);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [sessionId, enabled, accessToken, onHidden]);
}

