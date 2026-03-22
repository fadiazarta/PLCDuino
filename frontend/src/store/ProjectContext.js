import React, { createContext, useContext, useReducer, useCallback, useEffect, useRef } from "react";
import {
  CURRENT_SCHEMA_VERSION,
  BOARD_TARGETS,
  createProjectShell,
  migrateProject,
  validateProjectSchema,
  toExportJSON,
} from "@/lib/projectSchema";
import {
  loadAllProjects,
  saveAllProjects,
  loadCurrentId,
  saveCurrentId,
  addRecentProject,
  removeRecentProject,
  getRecentProjects,
} from "@/lib/persistence";
import {
  dedupeWireSegments,
  deriveBranchConnectionsFromWireSegments,
  maxWireRow,
  removeWireSegmentsAtPoint,
  segmentFromPoints,
  wireSegmentsFromBranchConnections,
} from "@/lib/wiring";
import {
  EDITABLE_BRANCH_MAX_ROW,
  isEditableInsertRow,
  isEditableVerticalSpan,
} from "@/lib/ladderEditingRules";
import {
  getProjectRuntimeSettings,
  isRetentiveAddress,
  normalizeRuntimeSettings,
} from "@/lib/runtimeSettings";

const ProjectContext = createContext(null);

const genId = () => Math.random().toString(36).substring(2, 10);

const ELEMENT_TYPES = {
  NO: { label: "NO Contact", category: "contact" },
  NC: { label: "NC Contact", category: "contact" },
  COIL: { label: "Coil", category: "output" },
  SET: { label: "Set (Latch)", category: "output" },
  RESET: { label: "Reset (Unlatch)", category: "output" },
  KEEP: { label: "Keep", category: "output" },
  TIMER: { label: "Timer (TON)", category: "output" },
  COUNTER: { label: "Counter (CNT)", category: "output" },
};

const NUM_COLS = 7;
const MAX_WIRE_ROWS = 12;
const RUN_LOCK_WARNING = "Stop RUN or Hardware Monitor before editing ladder diagram.";
const BRANCH_SCOPE_WARNING =
  "MVP branch guard: only row 0-1 additions are allowed.";
const MONITOR_FORCE_LOCK_WARNING =
  "Hardware Monitor active: manual force is disabled (watch-only).";
const RUN_LOCKED_MUTATION_ACTIONS = new Set([
  "UPDATE_PROJECT_META",
  "UPDATE_PROJECT",
  "SET_RUNGS",
  "ADD_RUNG",
  "DELETE_RUNG",
  "MOVE_RUNG",
  "PLACE_ELEMENT",
  "REMOVE_ELEMENT",
  "UPDATE_ELEMENT",
  "UPDATE_RUNG_COMMENT",
  "ADD_BRANCH",
  "INSERT_VERTICAL_LINK",
  "INSERT_HORIZONTAL_LINK",
  "ADD_WIRE_SEGMENT",
  "REMOVE_WIRES_AT_POINT",
  "IMPORT_PROJECT",
]);

function isDiagramLockedMode(simMode) {
  return simMode === "running" || simMode === "monitoring";
}

function createEmptySimState(overrides = {}) {
  return {
    inputs: {},
    outputs: {},
    analogs: {},
    filteredInputs: {},
    forcedInputs: {},
    memory: {},
    timers: {},
    counters: {},
    registers: {},
    inputFilters: {},
    fault: { active: false, code: "" },
    ...overrides,
  };
}

function normalizeBoolMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    out[String(key).toUpperCase()] = !!value;
  }
  return out;
}

function normalizeForcedMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!value) continue;
    out[String(key).toUpperCase()] = true;
  }
  return out;
}

function normalizeTimerMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, timer] of Object.entries(raw)) {
    const address = String(key).toUpperCase();
    const value = Number(timer?.value);
    const preset = Number(timer?.preset);
    out[address] = {
      value: Number.isFinite(value) ? value : 0,
      preset: Number.isFinite(preset) ? preset : 0,
      done: !!timer?.done,
      running: !!timer?.running,
    };
  }
  return out;
}

function normalizeCounterMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, counter] of Object.entries(raw)) {
    const address = String(key).toUpperCase();
    const value = Number(counter?.value);
    const preset = Number(counter?.preset);
    out[address] = {
      value: Number.isFinite(value) ? value : 0,
      preset: Number.isFinite(preset) ? preset : 0,
      done: !!counter?.done,
      prevInput: false,
    };
  }
  return out;
}

function normalizeFaultState(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { active: false, code: "" };
  }
  return {
    active: !!raw.active,
    code: String(raw.code || ""),
  };
}

function buildStoppedSimState(simState, currentProject) {
  const stopped = createEmptySimState();
  const runtimeSettings = getProjectRuntimeSettings(currentProject);
  if (!runtimeSettings?.retentive?.enabled) return stopped;

  const prevMemory = simState?.memory || {};
  for (const [addr, val] of Object.entries(prevMemory)) {
    if (!isRetentiveAddress(addr, runtimeSettings)) continue;
    stopped.memory[addr] = !!val;
  }

  const prevCounters = simState?.counters || {};
  for (const [addr, ctr] of Object.entries(prevCounters)) {
    if (!isRetentiveAddress(addr, runtimeSettings)) continue;
    const value = Number(ctr?.value) || 0;
    const preset = Number(ctr?.preset) || 10;
    stopped.counters[addr] = {
      value,
      preset,
      done: value >= preset,
      prevInput: false,
    };
  }

  return stopped;
}

function mergeRuntimeSettings(baseRuntimeSettings, patchRuntimeSettings, boardTarget) {
  const base = normalizeRuntimeSettings(baseRuntimeSettings, boardTarget);
  if (!patchRuntimeSettings || typeof patchRuntimeSettings !== "object") return base;
  return normalizeRuntimeSettings(
    {
      ...base,
      ...patchRuntimeSettings,
      watchdog: {
        ...base.watchdog,
        ...(patchRuntimeSettings.watchdog || {}),
      },
      inputFilter: {
        ...base.inputFilter,
        ...(patchRuntimeSettings.inputFilter || {}),
        overrides: {
          ...(base.inputFilter?.overrides || {}),
          ...(patchRuntimeSettings.inputFilter?.overrides || {}),
        },
      },
      retentive: {
        ...base.retentive,
        ...(patchRuntimeSettings.retentive || {}),
      },
    },
    boardTarget
  );
}

function appendConsoleMessage(state, type, text) {
  const last = state.consoleMessages[state.consoleMessages.length - 1];
  if (last?.type === type && last?.text === text && Date.now() - (last?.time || 0) < 250) {
    return state;
  }
  return {
    ...state,
    consoleMessages: [...state.consoleMessages, { type, text, time: Date.now() }].slice(-200),
  };
}

function createDefaultRung(number) {
  return {
    id: genId(),
    number,
    comment: "",
    cells: {},
    numBranches: 0,
    branchConnections: [],
    wireSegments: [],
  };
}

function normalizeRungWiring(rung) {
  const explicitSegments = Array.isArray(rung.wireSegments) ? rung.wireSegments : [];
  const legacySegments =
    explicitSegments.length > 0
      ? []
      : wireSegmentsFromBranchConnections(rung.branchConnections || [], NUM_COLS);

  const wireSegments = dedupeWireSegments(
    [...explicitSegments, ...legacySegments],
    NUM_COLS,
    MAX_WIRE_ROWS
  );
  const branchConnections = deriveBranchConnectionsFromWireSegments(wireSegments, NUM_COLS);
  const derivedMaxBranch = branchConnections.reduce(
    (maxV, br) => Math.max(maxV, Number(br.branchRow) || 0),
    0
  );
  const maxCellRow = Object.values(rung.cells || {}).reduce(
    (maxV, el) => Math.max(maxV, Number(el?.row) || 0),
    0
  );
  const numBranches = Math.max(
    maxCellRow,
    maxWireRow(wireSegments),
    derivedMaxBranch
  );

  return { ...rung, wireSegments, branchConnections, numBranches };
}

function normalizeProjectWiring(project) {
  if (!project || !Array.isArray(project.rungs)) return project;
  return {
    ...project,
    runtimeSettings: getProjectRuntimeSettings(project),
    rungs: project.rungs.map((r) => normalizeRungWiring(r)),
  };
}

function toggleWireSegment(segments, segment) {
  const normalized = dedupeWireSegments(segments || [], NUM_COLS, MAX_WIRE_ROWS);
  const candidate = dedupeWireSegments([segment], NUM_COLS, MAX_WIRE_ROWS)[0];
  if (!candidate) return normalized;
  const idx = normalized.findIndex(
    (s) => s.orientation === candidate.orientation && s.x === candidate.x && s.y === candidate.y
  );
  if (idx >= 0) {
    const next = [...normalized];
    next.splice(idx, 1);
    return next;
  }
  return dedupeWireSegments([...normalized, candidate], NUM_COLS, MAX_WIRE_ROWS);
}

function createElement(type, address = "", col = 0, row = 0) {
  const el = {
    id: genId(),
    type,
    address,
    label: "",
    col,
    row,
    params: {},
  };
  if (type === "TIMER") {
    el.params = { preset: 10, timeBase: 100 };
  }
  if (type === "COUNTER") {
    el.params = { preset: 10 };
  }
  return el;
}

function getDefaultAddress(type) {
  const map = {
    NO: "X0", NC: "X0", COIL: "Y0", SET: "Y0",
    RESET: "Y0", KEEP: "Y0", TIMER: "T0", COUNTER: "C0",
  };
  return map[type] || "X0";
}

function createDefaultProject(name = "New Project", boardTarget = "nano") {
  const shell = createProjectShell(name, boardTarget);

  // Seed with example rungs so the editor never starts empty.
  const rung0 = createDefaultRung(0);
  rung0.comment = "Start button AND safety";
  rung0.cells = {
    "0-0": createElement("NO", "X0", 0, 0),
    "0-1": createElement("NO", "X1", 1, 0),
    "0-6": createElement("COIL", "Y0", 6, 0),
  };

  const rung1 = createDefaultRung(1);
  rung1.comment = "Motor control OR";
  rung1.numBranches = 1;
  rung1.branchConnections = [{ startCol: 0, endCol: 1, branchRow: 1 }];
  rung1.cells = {
    "0-0": createElement("NO", "X2", 0, 0),
    "0-6": createElement("COIL", "Y1", 6, 0),
    "1-0": createElement("NO", "X3", 0, 1),
  };
  Object.assign(rung1, normalizeRungWiring(rung1));

  const rung2 = createDefaultRung(2);
  rung2.comment = "E-stop latch";
  rung2.cells = {
    "0-0": createElement("NC", "X0", 0, 0),
    "0-6": createElement("SET", "M0", 6, 0),
  };

  const rung3 = createDefaultRung(3);

  shell.rungs = [rung0, rung1, rung2, rung3];
  shell.savedAt = Date.now(); // newly created = saved
  return shell;
}

// ═══════════════════════════════════════
// State
// ═══════════════════════════════════════

const initialState = {
  projects: loadAllProjects(),
  currentProject: null,
  isDirty: false,
  selectedTool: null,
  selectedElementId: null,
  selectedRungId: null,
  selectedSlot: null,
  selectedGridPoint: null,
  simMode: "stopped",
  simState: createEmptySimState(),
  prevSimPower: {},
  scanCount: 0,
  errors: [],
  consoleMessages: [
    { type: "info", text: "PLCDuino ready.", time: Date.now() },
  ],
};

// ═══════════════════════════════════════
// Helpers for reducer
// ═══════════════════════════════════════

/** Persist project list and return new projects array + updated currentProject */
function persistAndReturn(state, updated) {
  const projects = state.projects.map((p) => (p.id === updated.id ? updated : p));
  saveAllProjects(projects);
  return { projects, currentProject: updated };
}

function findElementCellById(rung, elementId) {
  if (!rung || !elementId) return null;
  for (const [cellKey, el] of Object.entries(rung.cells || {})) {
    if (el?.id !== elementId) continue;
    const [rowStr, colStr] = cellKey.split("-");
    const row = Number(rowStr);
    const col = Number(colStr);
    if (Number.isInteger(row) && Number.isInteger(col)) {
      return { row, col, id: el.id };
    }
  }
  return null;
}

// ═══════════════════════════════════════
// Reducer
// ═══════════════════════════════════════

function reducer(state, action) {
  if (isDiagramLockedMode(state.simMode) && RUN_LOCKED_MUTATION_ACTIONS.has(action.type)) {
    return appendConsoleMessage(state, "warning", RUN_LOCK_WARNING);
  }

  switch (action.type) {

    // ── Project CRUD ──

    case "SET_PROJECTS":
      return { ...state, projects: action.payload };

    case "CREATE_PROJECT": {
      const { name, boardTarget } = action.payload || {};
      const proj = normalizeProjectWiring(
        createDefaultProject(name || "New Project", boardTarget || "nano")
      );
      const projects = [...state.projects, proj];
      saveAllProjects(projects);
      addRecentProject(proj);
      return {
        ...state,
        projects,
        currentProject: proj,
        isDirty: false,
        selectedTool: null,
        selectedElementId: null,
        selectedRungId: null,
        selectedSlot: null,
        selectedGridPoint: null,
      };
    }

    case "OPEN_PROJECT": {
      const proj = state.projects.find((p) => p.id === action.payload);
      if (!proj) return state;
      const normalizedProj = normalizeProjectWiring({ ...proj });
      saveCurrentId(proj.id);
      addRecentProject(normalizedProj);
      return {
        ...state,
        currentProject: normalizedProj,
        isDirty: false,
        selectedElementId: null,
        selectedRungId: null,
        selectedSlot: null,
        selectedGridPoint: null,
        simMode: "stopped",
        simState: createEmptySimState(),
      };
    }

    case "DELETE_PROJECT": {
      const projects = state.projects.filter((p) => p.id !== action.payload);
      saveAllProjects(projects);
      removeRecentProject(action.payload);
      const cp = state.currentProject?.id === action.payload ? null : state.currentProject;
      return {
        ...state,
        projects,
        currentProject: cp,
        isDirty: cp ? state.isDirty : false,
        selectedSlot: cp ? state.selectedSlot : null,
        selectedGridPoint: cp ? state.selectedGridPoint : null,
      };
    }

    // ── Explicit Save ──

    case "SAVE_PROJECT": {
      if (!state.currentProject) return state;
      const now = Date.now();
      const updated = { ...state.currentProject, savedAt: now, updatedAt: now };
      const { projects, currentProject } = persistAndReturn(state, updated);
      addRecentProject(currentProject);
      return { ...state, projects, currentProject, isDirty: false };
    }

    case "SAVE_PROJECT_AS": {
      if (!state.currentProject) return state;
      const { name, description } = action.payload || {};
      const now = Date.now();
      const newProj = {
        ...state.currentProject,
        id: genId(),
        name: name || state.currentProject.name + " (Copy)",
        description: description ?? state.currentProject.description,
        createdAt: now,
        updatedAt: now,
        savedAt: now,
      };
      const projects = [...state.projects, newProj];
      saveAllProjects(projects);
      saveCurrentId(newProj.id);
      addRecentProject(newProj);
      return { ...state, projects, currentProject: newProj, isDirty: false, selectedSlot: null, selectedGridPoint: null };
    }

    // ── Project Metadata ──

    case "UPDATE_PROJECT_META": {
      if (!state.currentProject) return state;
      const changes = action.payload || {};
      const nextBoardTarget = changes.boardTarget || state.currentProject.boardTarget || "nano";
      const mergedRuntimeSettings = mergeRuntimeSettings(
        state.currentProject.runtimeSettings,
        changes.runtimeSettings,
        nextBoardTarget
      );
      const updated = {
        ...state.currentProject,
        ...changes,
        runtimeSettings: mergedRuntimeSettings,
        updatedAt: Date.now(),
      };
      const { projects, currentProject } = persistAndReturn(state, updated);
      addRecentProject(currentProject);
      return { ...state, projects, currentProject, isDirty: true };
    }

    case "UPDATE_RUNTIME_SETTINGS": {
      if (!state.currentProject) return state;
      const boardTarget = state.currentProject.boardTarget || "nano";
      const mergedRuntimeSettings = mergeRuntimeSettings(
        state.currentProject.runtimeSettings,
        action.payload,
        boardTarget
      );
      const updated = {
        ...state.currentProject,
        runtimeSettings: mergedRuntimeSettings,
        updatedAt: Date.now(),
      };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }

    case "UPDATE_PROJECT": {
      if (!state.currentProject) return state;
      const boardTarget =
        action.payload?.boardTarget || state.currentProject.boardTarget || "nano";
      const updated = normalizeProjectWiring({
        ...state.currentProject,
        ...action.payload,
        runtimeSettings: mergeRuntimeSettings(
          state.currentProject.runtimeSettings,
          action.payload?.runtimeSettings,
          boardTarget
        ),
        updatedAt: Date.now(),
      });
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }

    // ── Rungs ──

    case "SET_RUNGS": {
      if (!state.currentProject) return state;
      const normalizedRungs = (action.payload || []).map((r) => normalizeRungWiring(r));
      const updated = { ...state.currentProject, rungs: normalizedRungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }

    case "ADD_RUNG": {
      if (!state.currentProject) return state;
      const rungs = [...state.currentProject.rungs];
      const idx = action.payload?.afterIndex ?? rungs.length - 1;
      const newRung = createDefaultRung(rungs.length);
      rungs.splice(idx + 1, 0, newRung);
      rungs.forEach((r, i) => (r.number = i));
      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return {
        ...state,
        projects,
        currentProject,
        isDirty: true,
        selectedRungId: newRung.id,
        selectedSlot: { rungId: newRung.id, row: 0, col: 0 },
        selectedGridPoint: { rungId: newRung.id, x: 0, row: 0 },
      };
    }

    case "DELETE_RUNG": {
      if (!state.currentProject) return state;
      let rungs = state.currentProject.rungs.filter((r) => r.id !== action.payload);
      if (rungs.length === 0) rungs = [createDefaultRung(0)];
      rungs.forEach((r, i) => (r.number = i));
      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return {
        ...state,
        projects,
        currentProject,
        isDirty: true,
        selectedRungId: null,
        selectedElementId: null,
        selectedSlot: null,
        selectedGridPoint: null,
      };
    }

    case "MOVE_RUNG": {
      if (!state.currentProject) return state;
      const { rungId, direction } = action.payload;
      const rungs = [...state.currentProject.rungs];
      const idx = rungs.findIndex((r) => r.id === rungId);
      if (idx < 0) return state;
      const newIdx = idx + direction;
      if (newIdx < 0 || newIdx >= rungs.length) return state;
      [rungs[idx], rungs[newIdx]] = [rungs[newIdx], rungs[idx]];
      rungs.forEach((r, i) => (r.number = i));
      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }

    // ── Elements ──

    case "PLACE_ELEMENT": {
      if (!state.currentProject) return state;
      const { rungId, col, row, type } = action.payload;
      const parsedRow = Number(row);
      if (!isEditableInsertRow(parsedRow)) {
        return appendConsoleMessage(state, "warning", BRANCH_SCOPE_WARNING);
      }
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== rungId) return r;
        const key = `${parsedRow}-${col}`;
        const addr = getDefaultAddress(type);
        const el = createElement(type, addr, col, parsedRow);
        return { ...r, cells: { ...r.cells, [key]: el } };
      });
      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return {
        ...state,
        projects,
        currentProject,
        isDirty: true,
        selectedElementId: null,
        selectedSlot: { rungId, row: parsedRow, col },
        selectedTool: null,
        selectedGridPoint: { rungId, x: Math.max(0, Math.min(col, NUM_COLS)), row: parsedRow },
      };
    }

    case "REMOVE_ELEMENT": {
      if (!state.currentProject) return state;
      const { rungId, cellKey } = action.payload;
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== rungId) return r;
        const newCells = { ...r.cells };
        delete newCells[cellKey];
        return { ...r, cells: newCells };
      });
      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      const [rowStr, colStr] = String(cellKey || "0-0").split("-");
      const row = Number(rowStr);
      const col = Number(colStr);
      return {
        ...state,
        projects,
        currentProject,
        isDirty: true,
        selectedElementId: null,
        selectedSlot: Number.isInteger(row) && Number.isInteger(col) ? { rungId, row, col } : state.selectedSlot,
      };
    }

    case "UPDATE_ELEMENT": {
      if (!state.currentProject) return state;
      const { rungId, cellKey, changes } = action.payload;
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== rungId) return r;
        const el = r.cells[cellKey];
        if (!el) return r;
        return { ...r, cells: { ...r.cells, [cellKey]: { ...el, ...changes } } };
      });
      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }

    case "UPDATE_RUNG_COMMENT": {
      if (!state.currentProject) return state;
      const { rungId, comment } = action.payload;
      const rungs = state.currentProject.rungs.map((r) =>
        r.id === rungId ? { ...r, comment } : r
      );
      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }
    case "ADD_BRANCH": {
      if (!state.currentProject) return state;
      const { rungId, startCol, endCol } = action.payload;
      const maxInputCol = NUM_COLS - 2;
      const parsedStart = Number(startCol);
      const parsedEnd = Number(endCol);
      const safeStart = Number.isFinite(parsedStart)
        ? Math.max(0, Math.min(parsedStart, maxInputCol))
        : 0;
      const safeEndRaw = Number.isFinite(parsedEnd)
        ? Math.max(0, Math.min(parsedEnd, maxInputCol))
        : safeStart;
      const safeEnd = Math.max(safeStart, safeEndRaw);
      const targetRung = state.currentProject.rungs.find((r) => r.id === rungId);
      if (!targetRung) return state;
      const branchRow = normalizeRungWiring(targetRung).numBranches + 1;
      if (branchRow > EDITABLE_BRANCH_MAX_ROW) {
        return appendConsoleMessage(state, "warning", BRANCH_SCOPE_WARNING);
      }
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== rungId) return r;
        const base = normalizeRungWiring(r);
        const nextSegments = [
          ...base.wireSegments,
          ...wireSegmentsFromBranchConnections(
            [{ startCol: safeStart, endCol: safeEnd, branchRow }],
            NUM_COLS
          ),
        ];
        return normalizeRungWiring({
          ...base,
          numBranches: branchRow,
          wireSegments: nextSegments,
        });
      });
      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }

    case "INSERT_VERTICAL_LINK": {
      if (!state.currentProject) return state;
      const { rungId, row, col, direction } = action.payload || {};
      const fromRow = Number(row);
      const fromCol = Number(col);
      const dir = Number(direction) < 0 ? -1 : 1;
      if (!Number.isInteger(fromRow) || !Number.isInteger(fromCol)) return state;
      if (fromCol < 0 || fromCol >= NUM_COLS) return state;
      const toRow = fromRow + dir;
      if (toRow < 0 || toRow > MAX_WIRE_ROWS) return state;
      if (!isEditableVerticalSpan(fromRow, toRow)) {
        return appendConsoleMessage(state, "warning", BRANCH_SCOPE_WARNING);
      }

      const x = Math.max(0, Math.min(fromCol, NUM_COLS));
      const vy = Math.min(fromRow, toRow);

      let changed = false;
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== rungId) return r;
        const base = normalizeRungWiring(r);
        const nextSegments = toggleWireSegment(base.wireSegments, {
          orientation: "V",
          x,
          y: vy,
        });

        const merged = normalizeRungWiring({
          ...base,
          wireSegments: nextSegments,
        });
        if (JSON.stringify(merged.wireSegments) !== JSON.stringify(base.wireSegments)) {
          changed = true;
        }
        return merged;
      });
      if (!changed) return state;

      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return {
        ...state,
        projects,
        currentProject,
        isDirty: true,
        selectedRungId: rungId,
        selectedSlot: {
          rungId,
          row: Math.min(toRow, currentProject.rungs.find((rr) => rr.id === rungId)?.numBranches || 0),
          col: fromCol,
        },
        selectedGridPoint: {
          rungId,
          x,
          row: Math.min(toRow, currentProject.rungs.find((rr) => rr.id === rungId)?.numBranches || 0),
        },
      };
    }

    case "INSERT_HORIZONTAL_LINK": {
      if (!state.currentProject) return state;
      const { rungId, row, col, direction } = action.payload || {};
      const fromRow = Number(row);
      const fromCol = Number(col);
      const dir = Number(direction) < 0 ? -1 : 1;
      if (!Number.isInteger(fromRow) || !Number.isInteger(fromCol)) return state;
      if (fromRow < 0 || fromRow > MAX_WIRE_ROWS) return state;
      if (!isEditableInsertRow(fromRow)) {
        return appendConsoleMessage(state, "warning", BRANCH_SCOPE_WARNING);
      }

      const hx = dir > 0 ? fromCol : fromCol - 1;
      if (hx < 0 || hx >= NUM_COLS) return state;
      const toCol = Math.max(0, Math.min(fromCol + dir, NUM_COLS - 1));

      let changed = false;
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== rungId) return r;
        const base = normalizeRungWiring(r);
        const nextSegments = toggleWireSegment(base.wireSegments, {
          orientation: "H",
          x: hx,
          y: fromRow,
        });
        const merged = normalizeRungWiring({
          ...base,
          wireSegments: nextSegments,
        });
        if (JSON.stringify(merged.wireSegments) !== JSON.stringify(base.wireSegments)) {
          changed = true;
        }
        return merged;
      });
      if (!changed) return state;

      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      const targetRung = currentProject.rungs.find((rr) => rr.id === rungId);
      const safeRow = Math.min(fromRow, targetRung?.numBranches || 0);
      return {
        ...state,
        projects,
        currentProject,
        isDirty: true,
        selectedRungId: rungId,
        selectedSlot: { rungId, row: safeRow, col: toCol },
        selectedGridPoint: { rungId, x: toCol, row: safeRow },
      };
    }

    case "ADD_WIRE_SEGMENT": {
      if (!state.currentProject) return state;
      const { rungId, from, to } = action.payload || {};
      const segment = segmentFromPoints(from, to, NUM_COLS, MAX_WIRE_ROWS);
      if (!segment) return state;
      const segmentInScope =
        segment.orientation === "H"
          ? isEditableInsertRow(segment.y)
          : isEditableVerticalSpan(segment.y, segment.y + 1);
      if (!segmentInScope) {
        return appendConsoleMessage(state, "warning", BRANCH_SCOPE_WARNING);
      }

      let changed = false;
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== rungId) return r;
        const base = normalizeRungWiring(r);
        const before = base.wireSegments.length;
        const nextSegments = dedupeWireSegments(
          [...base.wireSegments, segment],
          NUM_COLS,
          MAX_WIRE_ROWS
        );
        if (nextSegments.length === before) return base;
        changed = true;
        return normalizeRungWiring({ ...base, wireSegments: nextSegments });
      });
      if (!changed) return state;

      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }

    case "REMOVE_WIRES_AT_POINT": {
      if (!state.currentProject) return state;
      const { rungId, point } = action.payload || {};
      let changed = false;
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== rungId) return r;
        const base = normalizeRungWiring(r);
        const trimmed = removeWireSegmentsAtPoint(
          base.wireSegments,
          point,
          NUM_COLS,
          MAX_WIRE_ROWS
        );
        if (trimmed.length === base.wireSegments.length) return base;
        changed = true;
        return normalizeRungWiring({ ...base, wireSegments: trimmed });
      });
      if (!changed) return state;

      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return { ...state, projects, currentProject, isDirty: true };
    }

    // Selection / UI

    case "SELECT_TOOL":
      return { ...state, selectedTool: action.payload, selectedElementId: null };

    case "SELECT_ELEMENT":
      return { ...state, selectedElementId: action.payload, selectedTool: null };

    case "SELECT_RUNG": {
      const rungId = action.payload;
      const keepCurrentPoint = state.selectedGridPoint?.rungId === rungId;
      const keepSlot = state.selectedSlot?.rungId === rungId;
      return {
        ...state,
        selectedRungId: rungId,
        selectedElementId: null,
        selectedSlot: keepSlot || !rungId ? state.selectedSlot : { rungId, row: 0, col: 0 },
        selectedGridPoint: keepCurrentPoint || !rungId ? state.selectedGridPoint : { rungId, x: 0, row: 0 },
      };
    }

    case "SELECT_SLOT": {
      const slot = action.payload;
      if (!slot?.rungId) return state;
      const row = Math.max(0, Math.min(Number(slot.row) || 0, MAX_WIRE_ROWS));
      const col = Math.max(0, Math.min(Number(slot.col) || 0, NUM_COLS - 1));
      return {
        ...state,
        selectedRungId: slot.rungId,
        selectedSlot: { rungId: slot.rungId, row, col },
        selectedGridPoint: { rungId: slot.rungId, x: col, row },
        selectedElementId: null,
      };
    }

    case "MOVE_SLOT_CURSOR": {
      if (!state.currentProject) return state;
      const { rungId, row, col, rowDelta, colDelta } = action.payload || {};
      if (!rungId) return state;
      const currentRungIndex = state.currentProject.rungs.findIndex((r) => r.id === rungId);
      if (currentRungIndex < 0) return state;
      const rung = state.currentProject.rungs[currentRungIndex];
      const normalizedRung = normalizeRungWiring(rung);
      const maxRow = Math.max(0, Math.min(normalizedRung.numBranches || 0, MAX_WIRE_ROWS));

      const baseFromSlot =
        state.selectedSlot?.rungId === rungId ? state.selectedSlot : null;
      const baseFromElement = findElementCellById(rung, state.selectedElementId);
      const base = baseFromSlot || baseFromElement || { row: 0, col: 0 };

      const moveByDelta = Number(rowDelta) !== 0 || Number(colDelta) !== 0;
      const nextRowRaw = moveByDelta
        ? base.row + (Number(rowDelta) || 0)
        : (Number.isInteger(row) ? row : base.row);
      const nextColRaw = moveByDelta
        ? base.col + (Number(colDelta) || 0)
        : (Number.isInteger(col) ? col : base.col);
      let targetRungId = rungId;
      let targetMaxRow = maxRow;
      let nextRow = Math.max(0, Math.min(nextRowRaw, maxRow));
      const nextCol = Math.max(0, Math.min(nextColRaw, NUM_COLS - 1));

      // Arrow Up/Down can cross rung boundaries when cursor is at top/bottom row.
      if (moveByDelta && Number(colDelta) === 0 && Number(rowDelta) < 0 && nextRowRaw < 0) {
        const prevRung = state.currentProject.rungs[currentRungIndex - 1];
        if (prevRung) {
          const prevMaxRow = Math.max(
            0,
            Math.min(normalizeRungWiring(prevRung).numBranches || 0, MAX_WIRE_ROWS)
          );
          targetRungId = prevRung.id;
          targetMaxRow = prevMaxRow;
          nextRow = prevMaxRow;
        }
      } else if (moveByDelta && Number(colDelta) === 0 && Number(rowDelta) > 0 && nextRowRaw > maxRow) {
        const nextRung = state.currentProject.rungs[currentRungIndex + 1];
        if (nextRung) {
          const nextRungMaxRow = Math.max(
            0,
            Math.min(normalizeRungWiring(nextRung).numBranches || 0, MAX_WIRE_ROWS)
          );
          targetRungId = nextRung.id;
          targetMaxRow = nextRungMaxRow;
          nextRow = 0;
        }
      }
      nextRow = Math.max(0, Math.min(nextRow, targetMaxRow));

      if (
        state.selectedRungId === targetRungId &&
        state.selectedSlot?.rungId === targetRungId &&
        state.selectedSlot.row === nextRow &&
        state.selectedSlot.col === nextCol &&
        state.selectedGridPoint?.rungId === targetRungId &&
        state.selectedGridPoint.row === nextRow &&
        state.selectedGridPoint.x === nextCol &&
        state.selectedElementId == null
      ) {
        return state;
      }

      return {
        ...state,
        selectedRungId: targetRungId,
        selectedSlot: { rungId: targetRungId, row: nextRow, col: nextCol },
        selectedGridPoint: { rungId: targetRungId, x: nextCol, row: nextRow },
        selectedElementId: null,
      };
    }

    case "TOGGLE_CONTACT_TYPE_AT_SLOT": {
      if (!state.currentProject) return state;
      const payload = action.payload || {};
      const fallbackSlot = state.selectedSlot;
      const targetRungId = payload.rungId || fallbackSlot?.rungId || state.selectedRungId;
      if (!targetRungId) return state;

      const rung = state.currentProject.rungs.find((r) => r.id === targetRungId);
      if (!rung) return state;

      const slotFromSelectedElement = findElementCellById(rung, state.selectedElementId);
      const rowRaw = Number.isInteger(payload.row)
        ? payload.row
        : Number.isInteger(fallbackSlot?.row)
          ? fallbackSlot.row
          : slotFromSelectedElement?.row;
      const colRaw = Number.isInteger(payload.col)
        ? payload.col
        : Number.isInteger(fallbackSlot?.col)
          ? fallbackSlot.col
          : slotFromSelectedElement?.col;

      if (!Number.isInteger(rowRaw) || !Number.isInteger(colRaw)) return state;
      const targetCol = Math.max(0, Math.min(colRaw, NUM_COLS - 1));
      const cellKey = `${rowRaw}-${targetCol}`;
      const targetEl = rung.cells?.[cellKey];
      if (!targetEl || (targetEl.type !== "NO" && targetEl.type !== "NC")) return state;

      const nextType = targetEl.type === "NO" ? "NC" : "NO";
      const rungs = state.currentProject.rungs.map((r) => {
        if (r.id !== targetRungId) return r;
        return {
          ...r,
          cells: {
            ...r.cells,
            [cellKey]: {
              ...targetEl,
              type: nextType,
            },
          },
        };
      });

      const updated = { ...state.currentProject, rungs, updatedAt: Date.now() };
      const { projects, currentProject } = persistAndReturn(state, updated);
      return {
        ...state,
        projects,
        currentProject,
        isDirty: true,
      };
    }

    case "SELECT_GRID_POINT":
      return {
        ...state,
        selectedGridPoint: action.payload,
        selectedRungId: action.payload?.rungId ?? state.selectedRungId,
        selectedElementId: null,
      };

    // Simulation

    case "RESET_SIMULATION": {
      const nextSimState = buildStoppedSimState(state.simState, state.currentProject);
      return {
        ...state,
        simMode: "stopped",
        simState: nextSimState,
        prevSimPower: {},
        scanCount: 0,
      };
    }

    case "SET_SIM_MODE":
      return { ...state, simMode: action.payload };

    case "SET_SIM_STATE":
      return {
        ...state,
        simState: createEmptySimState(action.payload || {}),
        scanCount: state.scanCount + 1,
      };

    case "APPLY_HARDWARE_SNAPSHOT": {
      const snapshot = action.payload || {};
      const inputs = normalizeBoolMap(snapshot.x);
      const outputs = normalizeBoolMap(snapshot.y);
      const memory = normalizeBoolMap(snapshot.m);
      const forcedInputs = normalizeForcedMap(snapshot?.forced?.x);
      const timers = normalizeTimerMap(snapshot.t);
      const counters = normalizeCounterMap(snapshot.c);
      const fault = normalizeFaultState(snapshot.fault);
      const scan = Number(snapshot.scan);
      return {
        ...state,
        simState: createEmptySimState({
          ...state.simState,
          inputs,
          outputs,
          memory,
          forcedInputs,
          timers,
          counters,
          fault,
        }),
        scanCount: Number.isFinite(scan) ? Math.max(0, Math.floor(scan)) : state.scanCount,
      };
    }

    case "SET_PREV_SIM_POWER":
      return { ...state, prevSimPower: action.payload };

    case "TOGGLE_INPUT": {
      if (state.simMode === "monitoring") {
        return appendConsoleMessage(state, "warning", MONITOR_FORCE_LOCK_WARNING);
      }
      const addr = action.payload;
      const inputs = { ...state.simState.inputs };
      inputs[addr] = !inputs[addr];
      return { ...state, simState: { ...state.simState, inputs } };
    }

    case "SET_ANALOG_INPUT": {
      if (state.simMode === "monitoring") {
        return appendConsoleMessage(state, "warning", MONITOR_FORCE_LOCK_WARNING);
      }
      const { address, value } = action.payload;
      const analogs = { ...state.simState.analogs, [address]: value };
      return { ...state, simState: { ...state.simState, analogs } };
    }

    case "SET_REGISTER": {
      if (state.simMode === "monitoring") {
        return appendConsoleMessage(state, "warning", MONITOR_FORCE_LOCK_WARNING);
      }
      const { address: regAddr, value: regVal } = action.payload;
      const registers = { ...state.simState.registers, [regAddr]: regVal };
      return { ...state, simState: { ...state.simState, registers } };
    }

    // ── Errors / Console ──

    case "SET_ERRORS":
      return { ...state, errors: action.payload };

    case "ADD_CONSOLE_MSG":
      return {
        ...state,
        consoleMessages: [...state.consoleMessages, { ...action.payload, time: Date.now() }].slice(-200),
      };

    case "CLEAR_CONSOLE":
      return { ...state, consoleMessages: [] };

    // ── Import ──

    case "IMPORT_PROJECT": {
      const proj = normalizeProjectWiring(migrateProject(action.payload));
      proj.id = genId(); // always new id on import
      proj.updatedAt = Date.now();
      proj.savedAt = Date.now();
      const projects = [...state.projects, proj];
      saveAllProjects(projects);
      addRecentProject(proj);
      return {
        ...state,
        projects,
        currentProject: proj,
        isDirty: false,
        selectedTool: null,
        selectedElementId: null,
        selectedRungId: null,
        selectedSlot: null,
        selectedGridPoint: null,
      };
    }

    default:
      return state;
  }
}

// ═══════════════════════════════════════
// Provider
// ═══════════════════════════════════════

export function ProjectProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const simIntervalRef = useRef(null);

  // Auto-open last project
  useEffect(() => {
    const lastId = loadCurrentId();
    if (lastId && state.projects.find((p) => p.id === lastId) && !state.currentProject) {
      dispatch({ type: "OPEN_PROJECT", payload: lastId });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Simulation controls ──

  const startSimulation = useCallback(() => {
    if (state.simMode === "monitoring") {
      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: "warning", text: "Stop Hardware Monitor before starting local simulation." },
      });
      return;
    }
    dispatch({ type: "SET_SIM_MODE", payload: "running" });
    dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "info", text: "Simulation started." } });
  }, [state.simMode]);

  const stopSimulation = useCallback(() => {
    if (simIntervalRef.current) {
      clearInterval(simIntervalRef.current);
      simIntervalRef.current = null;
    }
    dispatch({ type: "RESET_SIMULATION" });
    dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "info", text: "Simulation stopped. Scan count reset." } });
  }, []);

  const pauseSimulation = useCallback(() => {
    if (state.simMode === "monitoring") return;
    dispatch({ type: "SET_SIM_MODE", payload: "paused" });
    dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "info", text: "Simulation paused." } });
  }, [state.simMode]);

  // ── Save helpers ──

  const saveProject = useCallback(() => {
    dispatch({ type: "SAVE_PROJECT" });
  }, []);

  const saveProjectAs = useCallback((name, description) => {
    dispatch({ type: "SAVE_PROJECT_AS", payload: { name, description } });
  }, []);

  const value = {
    state,
    dispatch,
    startSimulation,
    stopSimulation,
    pauseSimulation,
    saveProject,
    saveProjectAs,
    simIntervalRef,
    ELEMENT_TYPES,
    NUM_COLS,
    BOARD_TARGETS,
    createDefaultProject,
    createElement,
    getDefaultAddress,
    createDefaultRung,
  };

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error("useProject must be inside ProjectProvider");
  return ctx;
}

export const __TESTING__ = {
  reducer,
  createDefaultProject,
  createDefaultRung,
  createElement,
  NUM_COLS,
  MAX_WIRE_ROWS,
  EDITABLE_BRANCH_MAX_ROW,
};

// Re-export schema utilities for convenience
export { validateProjectSchema, toExportJSON, CURRENT_SCHEMA_VERSION } from "@/lib/projectSchema";

