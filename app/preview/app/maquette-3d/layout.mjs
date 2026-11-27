export const BUILDING = Object.freeze({ width: 36, depth: 30, band: 12, roomDepth: 10 });

// Coordinates: x west to east, z north to south; one scene unit equals one metre.
export const ZONES = Object.freeze([
  { id: "agents", label: "Agents IA", x: -12, z: -10, width: 12, depth: 10 },
  { id: "departments", label: "Départements", x: -12, z: 0, width: 12, depth: 10 },
  { id: "workspace", label: "Espace de travail", x: -12, z: 10, width: 12, depth: 10 },
  { id: "hall", label: "Hall central", x: 0, z: 0, width: 12, depth: 30 },
  { id: "analytics", label: "Analytics", x: 12, z: -10, width: 12, depth: 10 },
  { id: "settings", label: "Paramètres", x: 12, z: 0, width: 12, depth: 10 },
  { id: "missions", label: "Mission Control", x: 12, z: 10, width: 12, depth: 10 },
]);

export const DOORS = Object.freeze([-10, 0, 10]);
export const DOOR_WIDTH = 2;
export const SOUTH_ENTRY_WIDTH = 4;

export const HALL_GLASS_SEGMENTS = Object.freeze(
  [-BUILDING.depth / 2, ...DOORS.flatMap((z) => [z - DOOR_WIDTH / 2, z + DOOR_WIDTH / 2]), BUILDING.depth / 2]
    .reduce((segments, edge, index, edges) => {
      if (index % 2 === 0) segments.push([edge, edges[index + 1]]);
      return segments;
    }, []),
);
