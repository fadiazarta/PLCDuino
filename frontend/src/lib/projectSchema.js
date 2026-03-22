// PLCDuino Project Schema — v2
// Defines the canonical project structure, validation, and migration.

import { dedupeWireSegments, wireSegmentsFromBranchConnections } from "@/lib/wiring";
import { BOARD_PROFILES } from "@/lib/boardProfiles";
import { getProjectRuntimeSettings, normalizeRuntimeSettings } from "@/lib/runtimeSettings";

export const CURRENT_SCHEMA_VERSION = 2;

export const BOARD_TARGETS = Object.fromEntries(
  Object.entries(BOARD_PROFILES).map(([key, profile]) => [
    key,
    { label: profile.label, digital: profile.digital, analog: profile.analog, pwm: profile.pwm },
  ])
);

export const VALID_ELEMENT_TYPES = [
  "NO", "NC", "COIL", "SET", "RESET", "KEEP", "TIMER", "COUNTER",
];

const NUM_COLS = 7;

const genId = () => Math.random().toString(36).substring(2, 10);

// ─── Factory ────────────────────────────────────────────

export function createProjectShell(name = "New Project", boardTarget = "nano") {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: genId(),
    name,
    description: "",
    boardTarget,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    savedAt: null,
    runtimeSettings: normalizeRuntimeSettings(null, boardTarget),
    rungs: [],
  };
}

// ─── Validation ─────────────────────────────────────────

export function validateProjectSchema(data) {
  const errors = [];

  if (!data || typeof data !== "object") {
    return { valid: false, errors: ["Project data is not a valid object."], warnings: [] };
  }

  // Name
  if (typeof data.name !== "string" || !data.name.trim()) {
    errors.push("Missing or empty project name.");
  }
  if (
    data.runtimeSettings !== undefined &&
    (data.runtimeSettings === null || typeof data.runtimeSettings !== "object")
  ) {
    errors.push("runtimeSettings must be an object.");
  }

  // Rungs
  if (!Array.isArray(data.rungs)) {
    errors.push("Missing 'rungs' array.");
  } else {
    for (let i = 0; i < data.rungs.length; i++) {
      const rung = data.rungs[i];
      if (!rung || typeof rung !== "object") {
        errors.push(`Rung ${i}: not a valid object.`);
        continue;
      }
      if (typeof rung.id !== "string") {
        errors.push(`Rung ${i}: missing id.`);
      }
      if (rung.cells && typeof rung.cells === "object") {
        for (const [key, el] of Object.entries(rung.cells)) {
          if (!el || typeof el !== "object") {
            errors.push(`Rung ${i}, cell ${key}: not a valid object.`);
            continue;
          }
          if (!VALID_ELEMENT_TYPES.includes(el.type)) {
            errors.push(`Rung ${i}, cell ${key}: unknown type '${el.type}'.`);
          }
          if (typeof el.address !== "string") {
            errors.push(`Rung ${i}, cell ${key}: missing address.`);
          }
        }
      }
      if (rung.wireSegments && !Array.isArray(rung.wireSegments)) {
        errors.push(`Rung ${i}: wireSegments must be an array.`);
      }
    }
  }

  // Warnings (non-blocking)
  const warnings = [];
  if (!data.schemaVersion || data.schemaVersion < CURRENT_SCHEMA_VERSION) {
    warnings.push(`Older schema (v${data.schemaVersion || 1}). Will be migrated to v${CURRENT_SCHEMA_VERSION}.`);
  }
  if (data.boardTarget && !BOARD_TARGETS[data.boardTarget]) {
    warnings.push(`Unknown board target '${data.boardTarget}'. Defaulting to 'nano'.`);
  }

  const runtimeSettings = getProjectRuntimeSettings(data);
  if (runtimeSettings.inputFilter.defaultDebounceMs < 0) {
    errors.push("runtimeSettings.inputFilter.defaultDebounceMs must be >= 0.");
  }
  if (runtimeSettings.watchdog.timeoutMs < 250) {
    errors.push("runtimeSettings.watchdog.timeoutMs must be >= 250.");
  }

  return { valid: errors.length === 0, errors, warnings };
}

// ─── Migration ──────────────────────────────────────────

export function migrateProject(data) {
  if (!data || typeof data !== "object") return data;

  const project = { ...data };

  // v1 → v2: add schemaVersion, boardTarget, savedAt
  if (!project.schemaVersion || project.schemaVersion < 2) {
    project.schemaVersion = CURRENT_SCHEMA_VERSION;
    project.boardTarget = project.boardTarget || "nano";
    project.savedAt = project.savedAt ?? project.updatedAt ?? Date.now();
  }

  // Ensure required fields exist
  project.id = project.id || genId();
  project.name = project.name || "Untitled";
  project.description = project.description ?? "";
  project.boardTarget = BOARD_TARGETS[project.boardTarget] ? project.boardTarget : "nano";
  project.createdAt = project.createdAt || Date.now();
  project.updatedAt = project.updatedAt || Date.now();
  project.runtimeSettings = getProjectRuntimeSettings(project);
  if (Object.prototype.hasOwnProperty.call(project, "uploadFqbn")) {
    delete project.uploadFqbn;
  }

  // Normalize rungs
  project.rungs = (project.rungs || []).map((rung, i) => ({
    id: rung.id || genId(),
    number: typeof rung.number === "number" ? rung.number : i,
    comment: rung.comment || "",
    cells: rung.cells || {},
    numBranches: rung.numBranches || 0,
    branchConnections: Array.isArray(rung.branchConnections) ? rung.branchConnections : [],
    wireSegments: dedupeWireSegments(
      Array.isArray(rung.wireSegments) && rung.wireSegments.length > 0
        ? rung.wireSegments
        : wireSegmentsFromBranchConnections(
            Array.isArray(rung.branchConnections) ? rung.branchConnections : [],
            NUM_COLS
          ),
      NUM_COLS
    ),
  }));

  // Normalize cells inside rungs
  for (const rung of project.rungs) {
    for (const [key, el] of Object.entries(rung.cells)) {
      rung.cells[key] = {
        id: el.id || genId(),
        type: el.type || "NO",
        address: el.address || "X0",
        label: el.label || "",
        col: typeof el.col === "number" ? el.col : 0,
        row: typeof el.row === "number" ? el.row : 0,
        params: el.params || {},
      };
    }
  }

  return project;
}

// ─── Export helpers ─────────────────────────────────────

/** Produce a clean JSON-safe copy of a project for export. */
export function toExportJSON(project) {
  return {
    schemaVersion: project.schemaVersion || CURRENT_SCHEMA_VERSION,
    name: project.name,
    description: project.description || "",
    boardTarget: project.boardTarget || "nano",
    runtimeSettings: getProjectRuntimeSettings(project),
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    rungs: (project.rungs || []).map((rung) => ({
      id: rung.id,
      number: rung.number,
      comment: rung.comment || "",
      cells: rung.cells || {},
      numBranches: rung.numBranches || 0,
      branchConnections: rung.branchConnections || [],
      wireSegments: rung.wireSegments || [],
    })),
  };
}
