import assert from "node:assert/strict";
import test from "node:test";
import {
  assertDependenciesSucceeded,
  assertTaskCanBeClaimed,
  expiredRunRecovery,
} from "./mission-execution.js";
import { canExecuteAssignedTask } from "./mission-permissions.js";
import {
  buildMissionSupervision,
  type MissionSupervisionInput,
} from "./mission-supervision.js";

const supervisionNow = new Date("2026-11-19T12:00:00Z");
const baseSupervision: MissionSupervisionInput = {
  mission: {
    id: "mission-1",
    request: "Préparer un lancement.",
    objective: "Consolider les contributions.",
    lifecycle: "in_progress",
    priority: "normal",
    dueAt: null,
  },
  tasks: [
    {
      id: "task-1",
      description: "Analyser le marché.",
      status: "succeeded",
      dueAt: null,
      blockedReason: null,
      nextAttemptAt: null,
      agent: { profileKey: "marketing-seo", name: "Alex" },
      agentAvailable: true,
      agentPermissionsAvailable: true,
    },
  ],
  dependencies: [],
  runs: [
    {
      id: "run-1",
      taskId: "task-1",
      status: "succeeded",
      attempt: 1,
      retryable: false,
      leaseExpiresAt: null,
      completedAt: supervisionNow,
      resultAvailable: true,
    },
  ],
  deliverables: [
    { id: "deliverable-1", title: "Synthèse", required: true, status: "accepted" },
  ],
};

test("une tâche sans permissions effectives n’est pas annoncée comme prête", () => {
  const result = buildMissionSupervision({
    ...baseSupervision,
    tasks: [{ ...baseSupervision.tasks[0], status: "pending", agentPermissionsAvailable: false }],
    runs: [],
  }, supervisionNow);
  assert.deepEqual(result.readyTaskIds, []);
  assert.ok(result.issues.some((issue) => issue.kind === "agent-permission-missing"));
});

test("seule l'identité de l'agent affecté et activé peut traiter la sous-tâche", () => {
  const agent = {
    id: "workspace-agent-id",
    profileKey: "marketing-seo",
    enabled: true,
  };
  assert.equal(
    canExecuteAssignedTask("workspace-agent-id", agent, "marketing-seo"),
    true,
  );
  assert.equal(
    canExecuteAssignedTask("other-agent-id", agent, "marketing-seo"),
    false,
  );
  assert.equal(
    canExecuteAssignedTask("workspace-agent-id", agent, "content-creative"),
    false,
  );
  assert.equal(
    canExecuteAssignedTask(
      "workspace-agent-id",
      { ...agent, enabled: false },
      "marketing-seo",
    ),
    false,
  );
  assert.equal(canExecuteAssignedTask(null, agent, "marketing-seo"), false);
});

test("une tâche terminée, annulée, bloquée ou déjà en cours ne peut pas être réclamée", () => {
  for (const status of ["succeeded", "cancelled", "blocked", "running"] as const) {
    assert.throws(() => assertTaskCanBeClaimed(status));
  }
  assert.doesNotThrow(() => assertTaskCanBeClaimed("pending"));
  assert.doesNotThrow(() => assertTaskCanBeClaimed("failed"));
});

test("toutes les dépendances doivent avoir réussi avant la réclamation", () => {
  assert.doesNotThrow(() => assertDependenciesSucceeded(["succeeded", "succeeded"]));
  for (const status of ["pending", "running", "failed", "blocked", "cancelled"] as const) {
    assert.throws(() => assertDependenciesSucceeded(["succeeded", status]));
  }
});

test("la reprise distingue lease actif, résultat persistant et interruption sans résultat", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  assert.equal(
    expiredRunRecovery("running", new Date(now.getTime() + 1), false, now),
    "not-expired",
  );
  assert.equal(
    expiredRunRecovery("succeeded", new Date(now.getTime() - 1), false, now),
    "not-expired",
  );
  assert.equal(
    expiredRunRecovery("running", new Date(now.getTime() - 1), false, now),
    "retryable",
  );
  assert.equal(
    expiredRunRecovery("running", new Date(now.getTime() - 1), true, now),
    "manual-review",
  );
  assert.equal(expiredRunRecovery("running", null, false, now), "not-expired");
});

test("la supervision consolide une contribution seule sans exposer son contenu", () => {
  const supervision = buildMissionSupervision(baseSupervision, supervisionNow);
  assert.deepEqual(supervision.readyTaskIds, []);
  assert.deepEqual(supervision.issues, []);
  assert.equal(supervision.tasks[0].runs[0].resultAvailable, true);
  assert.equal(JSON.stringify(supervision).includes("contenu confidentiel"), false);
});

test("la supervision rattache les runs, agents et dépendances de plusieurs contributions", () => {
  const input: MissionSupervisionInput = {
    ...baseSupervision,
    tasks: [
      ...baseSupervision.tasks,
      {
        id: "task-2",
        description: "Préparer les recommandations.",
        status: "pending",
        dueAt: null,
        blockedReason: null,
        nextAttemptAt: null,
        agent: { profileKey: "business-strategist", name: "Marcus" },
        agentAvailable: true,
        agentPermissionsAvailable: true,
      },
    ],
    dependencies: [{ taskId: "task-2", dependsOnTaskId: "task-1" }],
  };
  const supervision = buildMissionSupervision(input, supervisionNow);
  assert.deepEqual(supervision.tasks[1].dependencies, [{
    taskId: "task-1",
    description: "Analyser le marché.",
    status: "succeeded",
    satisfied: true,
  }]);
  assert.deepEqual(supervision.readyTaskIds, []);
  assert.ok(supervision.issues.some((issue) =>
    issue.kind === "dependency-access-unavailable" && issue.taskId === "task-2"
  ));
  assert.ok(supervision.issues.some((issue) =>
    issue.kind === "contribution-pending" && issue.taskId === "task-2"
  ));
});

test("la supervision signale échecs, leases expirés, dépendances et livrables non validés", () => {
  const input: MissionSupervisionInput = {
    ...baseSupervision,
    mission: {
      ...baseSupervision.mission,
      lifecycle: "in_review",
      dueAt: new Date("2026-11-18T12:00:00Z"),
    },
    tasks: [
      {
        id: "task-1",
        description: "Contribution échouée.",
        status: "failed",
        dueAt: new Date("2026-11-18T12:00:00Z"),
        blockedReason: null,
        nextAttemptAt: null,
        agent: { profileKey: "marketing-seo", name: "Alex" },
        agentAvailable: true,
        agentPermissionsAvailable: true,
      },
      {
        id: "task-2",
        description: "Contribution dépendante.",
        status: "pending",
        dueAt: null,
        blockedReason: null,
        nextAttemptAt: null,
        agent: { profileKey: "content-creative", name: "Lina" },
        agentAvailable: true,
        agentPermissionsAvailable: true,
      },
    ],
    dependencies: [{ taskId: "task-2", dependsOnTaskId: "task-1" }],
    runs: [
      {
        ...baseSupervision.runs[0],
        status: "running",
        leaseExpiresAt: new Date("2026-11-19T11:00:00Z"),
        resultAvailable: false,
      },
    ],
    deliverables: [
      { id: "deliverable-1", title: "Synthèse", required: true, status: "submitted" },
    ],
  };
  const supervision = buildMissionSupervision(input, supervisionNow);
  const issueKinds = supervision.issues.map(({ kind }) => kind);
  assert.ok(issueKinds.includes("task-failed"));
  assert.ok(issueKinds.includes("lease-expired"));
  assert.ok(issueKinds.includes("dependency-unsatisfied"));
  assert.ok(issueKinds.includes("mission-overdue"));
  assert.ok(issueKinds.includes("task-overdue"));
  assert.ok(issueKinds.includes("deliverable-incomplete"));
  assert.ok(issueKinds.includes("validation-pending"));
  assert.deepEqual(supervision.readyTaskIds, []);
});

test("la supervision reste prudente sur les tâches sans agent actif et les consolidations Jarvis", () => {
  const input: MissionSupervisionInput = {
    ...baseSupervision,
    tasks: [
      {
        ...baseSupervision.tasks[0],
        id: "unassigned",
        status: "pending",
        agent: null,
        agentAvailable: false,
        agentPermissionsAvailable: false,
      },
      {
        ...baseSupervision.tasks[0],
        id: "jarvis-consolidation",
        status: "pending",
        agent: { profileKey: "jarvis", name: "Jarvis" },
        agentAvailable: true,
        agentPermissionsAvailable: true,
      },
    ],
    dependencies: [{
      taskId: "jarvis-consolidation",
      dependsOnTaskId: "unassigned",
    }],
    runs: [],
  };
  const supervision = buildMissionSupervision(input, supervisionNow);
  assert.deepEqual(supervision.readyTaskIds, []);
  assert.ok(supervision.issues.some((issue) => issue.kind === "agent-unavailable"));
  assert.ok(supervision.issues.some((issue) =>
    issue.kind === "coordinator-task-unavailable"
  ));
});
