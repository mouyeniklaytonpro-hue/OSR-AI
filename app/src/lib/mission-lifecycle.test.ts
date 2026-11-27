import assert from "node:assert/strict";
import test from "node:test";
import { assertMissionTransition, type MissionLifecycle } from "./mission-lifecycle.js";
import { missionLifecycle } from "./db/schema.js";

test("les neuf statuts officiels des missions restent inchangés", () => {
  assert.deepEqual(missionLifecycle.enumValues, [
    "draft",
    "assigned",
    "in_progress",
    "waiting",
    "blocked",
    "in_review",
    "completed",
    "delivered",
    "archived",
  ]);
});

test("une mission suit le cycle normal puis devient immuable après archivage", () => {
  const deliverables = [{ required: true, status: "accepted" }];
  const path: MissionLifecycle[] = [
    "draft", "assigned", "in_progress", "in_review", "completed", "delivered", "archived",
  ];
  for (let index = 0; index < path.length - 1; index++) {
    const items = path[index + 1] === "in_review"
      ? [{ required: true, status: "submitted" }]
      : deliverables;
    assert.doesNotThrow(() => assertMissionTransition(path[index], path[index + 1], items));
  }
  assert.throws(() => assertMissionTransition("archived", "in_progress", deliverables));
  assert.throws(() => assertMissionTransition("draft", "delivered", deliverables));
});

test("attentes et blocages peuvent revenir en cours sans court-circuiter les transitions", () => {
  assert.doesNotThrow(() => assertMissionTransition("in_progress", "waiting", []));
  assert.doesNotThrow(() => assertMissionTransition("waiting", "blocked", []));
  assert.doesNotThrow(() => assertMissionTransition("blocked", "in_progress", []));
  assert.throws(() => assertMissionTransition("blocked", "delivered", []));
});

test("la validation est partielle et la livraison exige chaque livrable obligatoire accepté", () => {
  const partial = [
    { required: true, status: "accepted" },
    { required: true, status: "submitted" },
    { required: false, status: "draft" },
  ];
  assert.doesNotThrow(() => assertMissionTransition("in_progress", "in_review", partial));
  assert.throws(() => assertMissionTransition("in_review", "completed", partial));
  assert.throws(() => assertMissionTransition("completed", "delivered", partial));
  assert.doesNotThrow(() => assertMissionTransition("in_review", "in_progress", partial));
  partial[1].status = "accepted";
  assert.doesNotThrow(() => assertMissionTransition("in_review", "completed", partial));
});

test("la validation nécessite au moins une version soumise", () => {
  assert.throws(() => assertMissionTransition("in_progress", "in_review", []));
  assert.throws(() => assertMissionTransition(
    "in_progress", "in_review", [{ required: true, status: "draft" }],
  ));
});
