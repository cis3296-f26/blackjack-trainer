import { useCallback, useEffect, useRef, useState } from "react";
import {
  emptyAccountStats,
  initialStatsSync,
  syncStats,
  type AccountStats,
  type RoundRecord,
  type StatsSync,
  type StatsSyncEvent,
} from "./engine/stat";
import { loadStats, saveStats } from "./statsStorage";

export type StatsStatus = "loading" | "ready" | "loadError" | "saveError";

export function useAccountStats(uid: string) {
  const [stats, setStats] = useState<AccountStats>(emptyAccountStats);
  const [status, setStatus] = useState<StatsStatus>("loading");
  // The loaded stats and any rounds waiting for them; the rules live in syncStats
  const sync = useRef<StatsSync>(initialStatsSync);

  // Applies one event, shows the result, and saves if the saved data changed.
  // Each save writes the whole document, so a failed save is fixed by the next one.
  const apply = useCallback(
    (event: StatsSyncEvent) => {
      const { sync: next, save } = syncStats(sync.current, event);
      sync.current = next;
      if (next.stats) setStats(next.stats);
      if (save) {
        saveStats(uid, save).then(
          () => setStatus("ready"),
          () => setStatus("saveError"),
        );
      } else if (event.type === "loaded") {
        setStatus("ready");
      }
    },
    [uid],
  );

  // Load the saved stats once; syncStats adds any rounds that finished while loading
  useEffect(() => {
    let cancelled = false;
    loadStats(uid).then(
      (saved) => {
        if (!cancelled) apply({ type: "loaded", saved });
      },
      () => {
        if (!cancelled) setStatus("loadError");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [uid, apply]);

  const record = useCallback((round: RoundRecord) => apply({ type: "record", round }), [apply]);
  const reset = useCallback(() => apply({ type: "reset" }), [apply]);

  return { stats, status, record, reset };
}
