import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EXTERNAL_ACTION_CATALOG,
  externalActionDescriptor,
} from "./external-action-catalog";
import { canonicalExternalActionParameters } from "./external-action-policy.server";

test("les niveaux distinguent lecture, préparation, écriture et opérations sensibles", () => {
  assert.equal(externalActionDescriptor("google", "gmail", "read")?.level, "read");
  assert.equal(externalActionDescriptor("google", "gmail", "create_draft")?.level, "prepare");
  assert.equal(externalActionDescriptor("google", "calendar", "create_event")?.level, "write");
  assert.equal(externalActionDescriptor("google", "gmail", "send")?.level, "sensitive");
  assert.equal(externalActionDescriptor("google", "drive", "delete_file")?.level, "sensitive");
  assert.equal(externalActionDescriptor("google", "calendar", "delete_file"), undefined);
  assert.equal(externalActionDescriptor("unknown", "gmail", "send"), undefined);
  assert.ok(EXTERNAL_ACTION_CATALOG.every((item) =>
    item.level !== "read" || !["send", "delete_file", "update_file", "update_event"].includes(item.operation),
  ));
});

test("l’empreinte est stable pour le même contenu et change si une donnée approuvée change", () => {
  const first = canonicalExternalActionParameters({
    recipient: "person@example.test",
    message: { subject: "Revue", body: "Brouillon" },
  });
  const reordered = canonicalExternalActionParameters({
    message: { body: "Brouillon", subject: "Revue" },
    recipient: "person@example.test",
  });
  const modified = canonicalExternalActionParameters({
    recipient: "other@example.test",
    message: { subject: "Revue", body: "Brouillon" },
  });
  assert.equal(first.sha256, reordered.sha256);
  assert.notEqual(first.sha256, modified.sha256);
  assert.equal(first.canonical, reordered.canonical);
});

test("les paramètres d’opération refusent les formes non JSON, profondes ou trop volumineuses", () => {
  assert.throws(() => canonicalExternalActionParameters(null), /objet JSON/);
  assert.throws(() => canonicalExternalActionParameters({ value: Number.NaN }), /nombre invalide/);
  assert.throws(() => canonicalExternalActionParameters({ value: undefined }), /objet JSON simple/);
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.throws(() => canonicalExternalActionParameters(cyclic), /références circulaires/);
  assert.throws(() => canonicalExternalActionParameters({ body: "x".repeat(70 * 1024) }), /taille maximale/);
  let deep: unknown = "leaf";
  for (let index = 0; index < 34; index += 1) deep = { nested: deep };
  assert.throws(() => canonicalExternalActionParameters(deep), /profondeur maximale/);
});

test("la normalisation conserve des objets JSON standards sans exposer la pollution de prototype", () => {
  const { parameters } = canonicalExternalActionParameters(
    JSON.parse('{"__proto__":{"polluted":true},"nested":{"value":"safe"}}'),
  );
  assert.equal(Object.getPrototypeOf(parameters), Object.prototype);
  assert.equal(Object.hasOwn(parameters, "__proto__"), true);
  assert.equal("polluted" in {}, false);
  assert.equal(Object.getPrototypeOf(parameters.nested), Object.prototype);
});
