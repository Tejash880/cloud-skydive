"use client";

import { useEffect } from "react";

/**
 * Prevents orphaned E2B billing when the user closes or backgrounds the browser tab.
 * Fires navigator.sendBeacon('/api/session/pause') on visibilitychange/beforeunload.
 */
export function useSessionLifecycle(sessionId: string | null, enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !sessionId) return;

    const sendPauseBeacon = () => {
      const payload = JSON.stringify({ sessionId });
      try {
        navigator.sendBeacon(
          "/api/session/pause",
          new Blob([payload], { type: "application/json" })
        );
      } catch {
        void fetch("/api/session/pause", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        });
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        sendPauseBeacon();
      }
    };

    window.addEventListener("beforeunload", sendPauseBeacon);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", sendPauseBeacon);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [sessionId, enabled]);
}
