import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILDING, DOORS, DOOR_WIDTH, HALL_GLASS_SEGMENTS, SOUTH_ENTRY_WIDTH, ZONES } from "./layout.mjs";

test("the seven zones cover the validated 36 m by 30 m plan", () => {
  assert.deepEqual(BUILDING, { width: 36, depth: 30, band: 12, roomDepth: 10 });
  assert.equal(ZONES.length, 7);
  const expected = {
    agents: [-12, -10, 12, 10],
    departments: [-12, 0, 12, 10],
    workspace: [-12, 10, 12, 10],
    hall: [0, 0, 12, 30],
    analytics: [12, -10, 12, 10],
    settings: [12, 0, 12, 10],
    missions: [12, 10, 12, 10],
  };
  assert.deepEqual(Object.fromEntries(ZONES.map(({ id, x, z, width, depth }) =>
    [id, [x, z, width, depth]])), expected);
  assert.equal(ZONES.reduce((area, zone) => area + zone.width * zone.depth, 0), 36 * 30);
});

test("three two-metre hall openings are centred in the six rooms", () => {
  assert.deepEqual(DOORS, [-10, 0, 10]);
  assert.equal(DOOR_WIDTH, 2);
  assert.equal(SOUTH_ENTRY_WIDTH, 4);
  assert.deepEqual(HALL_GLASS_SEGMENTS, [[-15, -11], [-9, -1], [1, 9], [11, 15]]);
  for (let i = 0; i < DOORS.length; i++) {
    assert.equal(HALL_GLASS_SEGMENTS[i][1], DOORS[i] - DOOR_WIDTH / 2);
    assert.equal(HALL_GLASS_SEGMENTS[i + 1][0], DOORS[i] + DOOR_WIDTH / 2);
  }
  for (const zone of ZONES.filter(({ id }) => id !== "hall")) {
    assert.ok(DOORS.includes(zone.z));
    assert.ok(Math.abs(zone.x) === BUILDING.band);
  }
});
