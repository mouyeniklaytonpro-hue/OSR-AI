import type { MissionLifecycle } from "./mission-lifecycle";

export type SupervisionTaskStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "blocked"
  | "cancelled";

export type SupervisionRunStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface MissionSupervisionInput {
  mission: {
    id: string;
    request: string;
    objective: string | null;
    lifecycle: MissionLifecycle | null;
    priority: "normal" | "high" | "urgent";
    dueAt: Date | null;
  };
  tasks: readonly {
    id: string;
    description: string;
    status: SupervisionTaskStatus;
    dueAt: Date | null;
    blockedReason: string | null;
    nextAttemptAt: Date | null;
    agent: { profileKey: string; name: string; id?: string } | null;
    agentAvailable: boolean;
    agentPermissionsAvailable: boolean;
  }[];
  dependencies: readonly {
    taskId: string;
    dependsOnTaskId: string;
  }[];
  runs: readonly {
    id: string;
    taskId: string | null;
    status: SupervisionRunStatus;
    attempt: number;
    retryable: boolean;
    leaseExpiresAt: Date | null;
    completedAt: Date | null;
    resultAvailable: boolean;
  }[];
  deliverables: readonly {
    id: string;
    title: string;
    required: boolean;
    status: "draft" | "submitted" | "accepted" | "rejected" | "correction_requested";
  }[];
}

export type MissionSupervisionIssueKind =
  | "contribution-pending"
  | "task-failed"
  | "task-blocked"
  | "agent-unavailable"
  | "agent-permission-missing"
  | "coordinator-task-unavailable"
  | "dependency-access-unavailable"
  | "lease-expired"
  | "dependency-unsatisfied"
  | "result-missing"
  | "mission-overdue"
  | "task-overdue"
  | "deliverable-incomplete"
  | "validation-pending";

export interface MissionSupervision {
  mission: MissionSupervisionInput["mission"];
  tasks: Array<{
    id: string;
    description: string;
    status: SupervisionTaskStatus;
    dueAt: string | null;
    blockedReason: string | null;
    nextAttemptAt: string | null;
    agent: MissionSupervisionInput["tasks"][number]["agent"];
    agentAvailable: boolean;
    agentPermissionsAvailable: boolean;
    dependencies: Array<{
      taskId: string;
      description: string;
      status: SupervisionTaskStatus;
      satisfied: boolean;
    }>;
    runs: Array<{
      id: string;
      status: SupervisionRunStatus;
      attempt: number;
      retryable: boolean;
      leaseExpiresAt: string | null;
      completedAt: string | null;
      resultAvailable: boolean;
    }>;
  }>;
  deliverables: MissionSupervisionInput["deliverables"];
  readyTaskIds: string[];
  issues: Array<{
    kind: MissionSupervisionIssueKind;
    taskId?: string;
    deliverableId?: string;
    relatedTaskIds?: string[];
    message: string;
    consequence: string;
    recommendation: string;
  }>;
}

function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

export function buildMissionSupervision(
  input: MissionSupervisionInput,
  now = new Date(),
): MissionSupervision {
  const taskById = new Map(input.tasks.map((task) => [task.id, task]));
  const runsByTask = new Map<string, MissionSupervisionInput["runs"][number][]>();
  for (const run of input.runs) {
    if (!run.taskId) continue;
    const taskRuns = runsByTask.get(run.taskId) ?? [];
    taskRuns.push(run);
    runsByTask.set(run.taskId, taskRuns);
  }
  for (const taskRuns of runsByTask.values()) {
    taskRuns.sort((left, right) => right.attempt - left.attempt);
  }

  const dependenciesByTask = new Map<
    string,
    MissionSupervisionInput["dependencies"][number][]
  >();
  for (const dependency of input.dependencies) {
    const taskDependencies = dependenciesByTask.get(dependency.taskId) ?? [];
    taskDependencies.push(dependency);
    dependenciesByTask.set(dependency.taskId, taskDependencies);
  }

  const issues: MissionSupervision["issues"] = [];
  const readyTaskIds: string[] = [];

  if (
    input.mission.dueAt &&
    input.mission.dueAt <= now &&
    input.mission.lifecycle !== "delivered" &&
    input.mission.lifecycle !== "archived"
  ) {
    issues.push({
      kind: "mission-overdue",
      message: "L’échéance de la mission est dépassée.",
      consequence: "La mission peut nécessiter une décision de priorisation.",
      recommendation: "Faire confirmer une nouvelle échéance ou une action par la direction.",
    });
  }

  for (const task of input.tasks) {
    const dependencies = (dependenciesByTask.get(task.id) ?? []).flatMap(
      ({ dependsOnTaskId }) => {
        const prerequisite = taskById.get(dependsOnTaskId);
        if (!prerequisite) return [];
        return [{
          taskId: prerequisite.id,
          description: prerequisite.description,
          status: prerequisite.status,
          satisfied: prerequisite.status === "succeeded",
        }];
      },
    );
    const runs = runsByTask.get(task.id) ?? [];
    const latestRun = runs[0];
    const hasActiveRun = runs.some(({ status }) =>
      status === "pending" || status === "running"
    );
    const dependenciesSatisfied = dependencies.every(({ satisfied }) => satisfied);

    if (task.status === "failed") {
      issues.push({
        kind: "task-failed",
        taskId: task.id,
        message: "La sous-tâche a échoué.",
        consequence: dependencies.some(({ satisfied }) => !satisfied)
          ? "Les sous-tâches dépendantes ne peuvent pas aboutir."
          : "Aucun résultat réussi n’est disponible pour cette contribution.",
        recommendation: latestRun?.retryable
          ? "Vérifier l’état et l’échéance de reprise avant toute nouvelle exécution."
          : "Faire examiner l’échec et autoriser une éventuelle réattribution ou correction.",
      });
    }

    const centralCoordinationRequiresWorkerCheck =
      task.agent?.profileKey === "jarvis" && dependencies.length > 0;
    if (centralCoordinationRequiresWorkerCheck) {
      issues.push({
        kind: "coordinator-task-unavailable",
        taskId: task.id,
        relatedTaskIds: dependencies.map(({ taskId }) => taskId),
        message: "La consolidation Jarvis nécessite une activation explicite du worker et des autorisations.",
        consequence: "La supervision ne peut pas confirmer la configuration du worker ni les accès aux contributions.",
        recommendation: "Vérifier la configuration et les autorisations avant l’exécution.",
      });
    }
    if (dependencies.length > 0) {
      issues.push({
        kind: "dependency-access-unavailable",
        taskId: task.id,
        relatedTaskIds: dependencies.map(({ taskId }) => taskId),
        message: "L’accès aux résultats des dépendances nécessite une vérification individuelle.",
        consequence: "Sans autorisations valides, la sous-tâche ne peut pas utiliser ces contributions.",
        recommendation: "Faire vérifier les autorisations du run et de chaque version avant l’exécution.",
      });
    }

    if (task.status === "pending" || task.status === "running") {
      issues.push({
        kind: "contribution-pending",
        taskId: task.id,
        message: "La contribution n’est pas encore terminée.",
        consequence: "Elle ne peut pas encore être incluse dans une consolidation.",
        recommendation: "Suivre l’exécution et ses dépendances sans lancer de doublon.",
      });
    }

    if (task.status === "blocked" || task.blockedReason) {
      issues.push({
        kind: "task-blocked",
        taskId: task.id,
        message: task.blockedReason ?? "La sous-tâche est bloquée.",
        consequence: "Cette sous-tâche ne peut pas être exécutée dans son état actuel.",
        recommendation: "Identifier la condition de déblocage; ne pas relancer avant sa résolution.",
      });
    }

    if (!task.agentAvailable) {
      issues.push({
        kind: "agent-unavailable",
        taskId: task.id,
        message: "Aucun agent activé et reconnu n’est disponible pour cette sous-tâche.",
        consequence: "La sous-tâche ne peut pas être réclamée par le worker.",
        recommendation: "Faire vérifier l’affectation et l’activation de l’agent par une personne autorisée.",
      });
    }
    if (task.agentAvailable && !task.agentPermissionsAvailable) {
      issues.push({
        kind: "agent-permission-missing",
        taskId: task.id,
        message: "L’agent ne dispose pas des permissions nécessaires à cette tâche.",
        consequence: "La sous-tâche ne peut pas être réclamée par le worker.",
        recommendation: "Faire vérifier les autorisations explicites de l’agent par la direction.",
      });
    }

    for (const run of runs) {
      if (
        run.status === "running" &&
        run.leaseExpiresAt !== null &&
        run.leaseExpiresAt <= now
      ) {
        issues.push({
          kind: "lease-expired",
          taskId: task.id,
          message: "Le lease de l’exécution a expiré.",
          consequence: run.resultAvailable
            ? "Un résultat existe et nécessite une réconciliation avant toute reprise."
            : "L’exécution n’a pas enregistré de résultat avant l’expiration.",
          recommendation: "Examiner l’exécution persistée et utiliser uniquement le mécanisme de reprise autorisé.",
        });
      }
    }

    if (
      task.status === "succeeded" &&
      !runs.some(({ status, resultAvailable }) =>
        status === "succeeded" && resultAvailable
      )
    ) {
      issues.push({
        kind: "result-missing",
        taskId: task.id,
        message: "La sous-tâche est terminée sans résultat persistant exploitable.",
        consequence: "La contribution ne peut pas être utilisée pour une consolidation.",
        recommendation: "Faire vérifier la persistance avant de préparer une consolidation.",
      });
    }

    if (
      task.dueAt &&
      task.dueAt <= now &&
      task.status !== "succeeded" &&
      task.status !== "cancelled"
    ) {
      issues.push({
        kind: "task-overdue",
        taskId: task.id,
        message: "L’échéance de la sous-tâche est dépassée.",
        consequence: "Le retard peut affecter les sous-tâches dépendantes et l’échéance de la mission.",
        recommendation: "Demander à la direction de confirmer la priorité ou une réattribution autorisée.",
      });
    }

    const unsatisfiedDependencies = dependencies.filter(({ satisfied }) => !satisfied);
    if (unsatisfiedDependencies.length) {
      issues.push({
        kind: "dependency-unsatisfied",
        taskId: task.id,
        relatedTaskIds: unsatisfiedDependencies.map(({ taskId }) => taskId),
        message: "Une ou plusieurs dépendances ne sont pas terminées avec succès.",
        consequence: "La sous-tâche ne doit pas être exécutée tant que ces contributions manquent.",
        recommendation: "Suivre les dépendances en attente ou résoudre leurs blocages.",
      });
    }

    const retryReady =
      task.status === "pending" ||
      (
        task.status === "failed" &&
        latestRun?.retryable === true &&
        (task.nextAttemptAt === null || task.nextAttemptAt <= now)
      );
    if (
      input.mission.lifecycle === "in_progress" &&
      retryReady &&
      !task.blockedReason &&
      task.agentAvailable &&
      task.agentPermissionsAvailable &&
      dependenciesSatisfied &&
      dependencies.length === 0 &&
      !hasActiveRun &&
      !centralCoordinationRequiresWorkerCheck
    ) {
      readyTaskIds.push(task.id);
    }
  }

  for (const deliverable of input.deliverables) {
    if (deliverable.required && deliverable.status !== "accepted") {
      issues.push({
        kind: "deliverable-incomplete",
        deliverableId: deliverable.id,
        message: `Le livrable obligatoire « ${deliverable.title} » n’est pas accepté.`,
        consequence: "La mission ne peut pas être considérée comme terminée ou livrée.",
        recommendation: deliverable.status === "submitted"
          ? "Attendre la décision d’un valideur humain autorisé."
          : "Faire compléter le livrable puis le soumettre à validation.",
      });
    }
  }

  if (
    input.mission.lifecycle === "in_review" &&
    input.deliverables.some(({ status }) => status === "submitted")
  ) {
    issues.push({
      kind: "validation-pending",
      message: "Une décision humaine est en attente sur un ou plusieurs livrables.",
      consequence: "La mission ne peut pas progresser vers son achèvement sans décision persistée.",
      recommendation: "Transmettre la demande à un directeur ou collaborateur explicitement autorisé.",
    });
  }

  return {
    mission: input.mission,
    tasks: input.tasks.map((task) => ({
      id: task.id,
      description: task.description,
      status: task.status,
      dueAt: iso(task.dueAt),
      blockedReason: task.blockedReason,
      nextAttemptAt: iso(task.nextAttemptAt),
      agent: task.agent,
      agentAvailable: task.agentAvailable,
      agentPermissionsAvailable: task.agentPermissionsAvailable,
      dependencies: (dependenciesByTask.get(task.id) ?? []).flatMap(
        ({ dependsOnTaskId }) => {
          const prerequisite = taskById.get(dependsOnTaskId);
          if (!prerequisite) return [];
          return [{
            taskId: prerequisite.id,
            description: prerequisite.description,
            status: prerequisite.status,
            satisfied: prerequisite.status === "succeeded",
          }];
        },
      ),
      runs: (runsByTask.get(task.id) ?? []).map((run) => ({
        id: run.id,
        status: run.status,
        attempt: run.attempt,
        retryable: run.retryable,
        leaseExpiresAt: iso(run.leaseExpiresAt),
        completedAt: iso(run.completedAt),
        resultAvailable: run.resultAvailable,
      })),
    })),
    deliverables: input.deliverables,
    readyTaskIds,
    issues,
  };
}
