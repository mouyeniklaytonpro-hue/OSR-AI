"use client";

import { useEffect, useState } from "react";
import { missionRequest } from "@/lib/mission-interface";
import type { MissionLifecycle } from "@/lib/mission-lifecycle";
import type { MissionSupervision } from "@/lib/mission-supervision";

export type Workspace = { id: string; name: string };
export type Mission = {
  id: string; workspaceId: string; request: string; objective: string | null;
  lifecycle: MissionLifecycle; priority: "normal" | "high" | "urgent";
  status?: "pending" | "running" | "awaiting_approval" | "succeeded" | "failed" | "cancelled";
  createdAt: string; dueAt: string | null;
};
export type MissionSnapshot = { mission: Mission; supervision: MissionSupervision };

export function missionUrl(workspaceId: string, missionId?: string, view?: string) {
  const params = new URLSearchParams({ workspaceId });
  if (missionId) params.set("missionId", missionId);
  if (view) params.set("view", view);
  return `/api/missions?${params}`;
}

export function useMissionOverview(workspaces: Workspace[], revision = 0, includeDetails = true) {
  const [missions, setMissions] = useState<Mission[]>([]);
  const [snapshots, setSnapshots] = useState<MissionSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(true);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [observedAt, setObservedAt] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setDetailLoading(true);
      setError("");
      setDetailError("");
      setMissions([]);
      setSnapshots([]);
      try {
        const lists = await Promise.all(workspaces.map((workspace) =>
          missionRequest<Mission[]>(missionUrl(workspace.id), { signal: controller.signal })));
        const all = lists.flat();
        if (controller.signal.aborted) return;
        setMissions(all);
        setObservedAt(Date.now());
        setLoading(false);
        if (!includeDetails) return;
        const snapshots: MissionSnapshot[] = [];
        let failed = "";
        for (let index = 0; index < all.length; index += 4) {
          const results = await Promise.allSettled(all.slice(index, index + 4).map(async (mission) => ({
            mission,
            supervision: await missionRequest<MissionSupervision>(
              missionUrl(mission.workspaceId, mission.id, "supervision"), { signal: controller.signal }),
          })));
          if (controller.signal.aborted) return;
          snapshots.push(...results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []));
          const failure = results.find((result) => result.status === "rejected");
          if (!failed && failure?.status === "rejected") {
            failed = failure.reason instanceof Error
              ? failure.reason.message
              : "Impossible de charger le suivi de mission.";
          }
        }
        setSnapshots(snapshots);
        if (failed) {
          setDetailError(`Une partie du suivi est indisponible. ${failed}`);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Impossible de charger les missions.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setDetailLoading(false);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [workspaces, revision, includeDetails]);

  return { missions, snapshots, loading, detailLoading, error, detailError, observedAt };
}
