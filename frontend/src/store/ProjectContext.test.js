import { __TESTING__ } from "@/store/ProjectContext";

const { reducer, createDefaultProject } = __TESTING__;

function makeBaseState(project) {
  return {
    projects: [project],
    currentProject: project,
    isDirty: false,
    selectedTool: null,
    selectedElementId: null,
    selectedRungId: project.rungs[0]?.id || null,
    selectedSlot: project.rungs[0] ? { rungId: project.rungs[0].id, row: 0, col: 0 } : null,
    selectedGridPoint: project.rungs[0] ? { rungId: project.rungs[0].id, x: 0, row: 0 } : null,
    simMode: "stopped",
    simState: {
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
    },
    prevSimPower: {},
    scanCount: 0,
    errors: [],
    consoleMessages: [],
  };
}

describe("ProjectContext reducer wiring/navigation", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("MOVE_SLOT_CURSOR uses selected element anchor when selectedSlot is missing", () => {
    const project = createDefaultProject("Test");
    const rung = project.rungs[0];
    const anchorElement = rung.cells["0-0"];
    const state = {
      ...makeBaseState(project),
      selectedRungId: rung.id,
      selectedSlot: null,
      selectedGridPoint: null,
      selectedElementId: anchorElement.id,
    };

    const next = reducer(state, {
      type: "MOVE_SLOT_CURSOR",
      payload: { rungId: rung.id, colDelta: 1, rowDelta: 0 },
    });

    expect(next.selectedSlot).toEqual({ rungId: rung.id, row: 0, col: 1 });
    expect(next.selectedGridPoint).toEqual({ rungId: rung.id, x: 1, row: 0 });
    expect(next.selectedElementId).toBeNull();
  });

  test("MOVE_SLOT_CURSOR prioritizes delta movement when row/col are also provided", () => {
    const project = createDefaultProject("Delta Priority");
    const rung = project.rungs[0];
    const state = {
      ...makeBaseState(project),
      selectedRungId: rung.id,
      selectedSlot: { rungId: rung.id, row: 0, col: 0 },
      selectedGridPoint: { rungId: rung.id, x: 0, row: 0 },
      selectedElementId: null,
    };

    const next = reducer(state, {
      type: "MOVE_SLOT_CURSOR",
      payload: { rungId: rung.id, row: 0, col: 0, rowDelta: 0, colDelta: 1 },
    });

    expect(next.selectedSlot).toEqual({ rungId: rung.id, row: 0, col: 1 });
    expect(next.selectedGridPoint).toEqual({ rungId: rung.id, x: 1, row: 0 });
  });

  test("INSERT_VERTICAL_LINK toggles same segment on and off", () => {
    const project = createDefaultProject("Toggle Vertical");
    const rung = project.rungs[0];
    const state = makeBaseState(project);

    const afterAdd = reducer(state, {
      type: "INSERT_VERTICAL_LINK",
      payload: { rungId: rung.id, row: 0, col: 1, direction: 1 },
    });
    const wireAfterAdd =
      afterAdd.currentProject.rungs.find((r) => r.id === rung.id)?.wireSegments || [];
    expect(
      wireAfterAdd.some((s) => s.orientation === "V" && s.x === 1 && s.y === 0)
    ).toBe(true);

    const afterRemove = reducer(afterAdd, {
      type: "INSERT_VERTICAL_LINK",
      payload: { rungId: rung.id, row: 0, col: 1, direction: 1 },
    });
    const wireAfterRemove =
      afterRemove.currentProject.rungs.find((r) => r.id === rung.id)?.wireSegments || [];
    expect(
      wireAfterRemove.some((s) => s.orientation === "V" && s.x === 1 && s.y === 0)
    ).toBe(false);
  });

  test("INSERT_HORIZONTAL_LINK toggles same segment on and off", () => {
    const project = createDefaultProject("Toggle Horizontal");
    const rung = project.rungs[0];
    const state = makeBaseState(project);

    const afterAdd = reducer(state, {
      type: "INSERT_HORIZONTAL_LINK",
      payload: { rungId: rung.id, row: 1, col: 0, direction: 1 },
    });
    const wireAfterAdd =
      afterAdd.currentProject.rungs.find((r) => r.id === rung.id)?.wireSegments || [];
    expect(
      wireAfterAdd.some((s) => s.orientation === "H" && s.x === 0 && s.y === 1)
    ).toBe(true);

    const afterRemove = reducer(afterAdd, {
      type: "INSERT_HORIZONTAL_LINK",
      payload: { rungId: rung.id, row: 1, col: 0, direction: 1 },
    });
    const wireAfterRemove =
      afterRemove.currentProject.rungs.find((r) => r.id === rung.id)?.wireSegments || [];
    expect(
      wireAfterRemove.some((s) => s.orientation === "H" && s.x === 0 && s.y === 1)
    ).toBe(false);
  });

  test("SELECT_SLOT maps selected grid point to left edge of active slot", () => {
    const project = createDefaultProject("Select Slot");
    const rung = project.rungs[0];
    const state = makeBaseState(project);

    const next = reducer(state, {
      type: "SELECT_SLOT",
      payload: { rungId: rung.id, row: 1, col: 3 },
    });

    expect(next.selectedGridPoint).toEqual({ rungId: rung.id, x: 3, row: 1 });
    expect(next.selectedElementId).toBeNull();
  });

  test("MOVE_SLOT_CURSOR ArrowUp crosses to previous rung when at top row", () => {
    const project = createDefaultProject("Cross Up");
    const fromRung = project.rungs[1];
    const prevRung = project.rungs[0];
    const state = {
      ...makeBaseState(project),
      selectedRungId: fromRung.id,
      selectedSlot: { rungId: fromRung.id, row: 0, col: 2 },
      selectedGridPoint: { rungId: fromRung.id, x: 2, row: 0 },
      selectedElementId: null,
    };

    const next = reducer(state, {
      type: "MOVE_SLOT_CURSOR",
      payload: { rungId: fromRung.id, rowDelta: -1, colDelta: 0 },
    });

    expect(next.selectedRungId).toBe(prevRung.id);
    expect(next.selectedSlot).toEqual({ rungId: prevRung.id, row: 0, col: 2 });
    expect(next.selectedGridPoint).toEqual({ rungId: prevRung.id, x: 2, row: 0 });
  });

  test("MOVE_SLOT_CURSOR ArrowDown crosses to next rung when at bottom row", () => {
    const project = createDefaultProject("Cross Down");
    const fromRung = project.rungs[1];
    const nextRung = project.rungs[2];
    const state = {
      ...makeBaseState(project),
      selectedRungId: fromRung.id,
      selectedSlot: { rungId: fromRung.id, row: 1, col: 2 },
      selectedGridPoint: { rungId: fromRung.id, x: 2, row: 1 },
      selectedElementId: null,
    };

    const next = reducer(state, {
      type: "MOVE_SLOT_CURSOR",
      payload: { rungId: fromRung.id, rowDelta: 1, colDelta: 0 },
    });

    expect(next.selectedRungId).toBe(nextRung.id);
    expect(next.selectedSlot).toEqual({ rungId: nextRung.id, row: 0, col: 2 });
    expect(next.selectedGridPoint).toEqual({ rungId: nextRung.id, x: 2, row: 0 });
  });

  test("TOGGLE_CONTACT_TYPE_AT_SLOT flips NO to NC and back", () => {
    const project = createDefaultProject("Toggle Contact");
    const rung = project.rungs[0];
    const state = {
      ...makeBaseState(project),
      selectedRungId: rung.id,
      selectedSlot: { rungId: rung.id, row: 0, col: 0 },
      selectedGridPoint: { rungId: rung.id, x: 0, row: 0 },
    };

    const afterFirstToggle = reducer(state, {
      type: "TOGGLE_CONTACT_TYPE_AT_SLOT",
      payload: { rungId: rung.id, row: 0, col: 0 },
    });
    const firstType = afterFirstToggle.currentProject.rungs.find((r) => r.id === rung.id)?.cells?.["0-0"]?.type;
    expect(firstType).toBe("NC");

    const afterSecondToggle = reducer(afterFirstToggle, {
      type: "TOGGLE_CONTACT_TYPE_AT_SLOT",
      payload: { rungId: rung.id, row: 0, col: 0 },
    });
    const secondType = afterSecondToggle.currentProject.rungs.find((r) => r.id === rung.id)?.cells?.["0-0"]?.type;
    expect(secondType).toBe("NO");
  });

  test("TOGGLE_CONTACT_TYPE_AT_SLOT is no-op for non-contact elements", () => {
    const project = createDefaultProject("Toggle No-op");
    const rung = project.rungs[0];
    const baseType = rung.cells["0-6"]?.type;
    const state = {
      ...makeBaseState(project),
      selectedRungId: rung.id,
      selectedSlot: { rungId: rung.id, row: 0, col: 6 },
      selectedGridPoint: { rungId: rung.id, x: 6, row: 0 },
    };

    const next = reducer(state, {
      type: "TOGGLE_CONTACT_TYPE_AT_SLOT",
      payload: { rungId: rung.id, row: 0, col: 6 },
    });
    const nextType = next.currentProject.rungs.find((r) => r.id === rung.id)?.cells?.["0-6"]?.type;
    expect(nextType).toBe(baseType);
    expect(next).toBe(state);
  });

  test("PLACE_ELEMENT is blocked by 1-level branch guard for row > 1", () => {
    const project = createDefaultProject("Branch Guard Place");
    const rung = project.rungs[0];
    const state = makeBaseState(project);

    const next = reducer(state, {
      type: "PLACE_ELEMENT",
      payload: { rungId: rung.id, row: 2, col: 1, type: "NO" },
    });

    const placed = next.currentProject.rungs.find((r) => r.id === rung.id)?.cells?.["2-1"];
    expect(placed).toBeUndefined();
    expect(next.consoleMessages[next.consoleMessages.length - 1]?.type).toBe("warning");
  });

  test("INSERT_VERTICAL_LINK is blocked by 1-level branch guard when extending to row 2", () => {
    const project = createDefaultProject("Branch Guard Vertical");
    const rung = project.rungs[1];
    const state = makeBaseState(project);

    const next = reducer(state, {
      type: "INSERT_VERTICAL_LINK",
      payload: { rungId: rung.id, row: 1, col: 1, direction: 1 },
    });

    const wire = next.currentProject.rungs.find((r) => r.id === rung.id)?.wireSegments || [];
    expect(wire.some((s) => s.orientation === "V" && s.x === 1 && s.y === 1)).toBe(false);
    expect(next.consoleMessages[next.consoleMessages.length - 1]?.type).toBe("warning");
  });

  test("running mode blocks mutation actions but still allows slot navigation", () => {
    const project = createDefaultProject("Run Lock");
    const rung = project.rungs[0];
    const runningState = {
      ...makeBaseState(project),
      simMode: "running",
      selectedRungId: rung.id,
      selectedSlot: { rungId: rung.id, row: 0, col: 0 },
      selectedGridPoint: { rungId: rung.id, x: 0, row: 0 },
    };

    const blocked = reducer(runningState, {
      type: "PLACE_ELEMENT",
      payload: { rungId: rung.id, row: 0, col: 2, type: "NO" },
    });
    expect(blocked.currentProject.rungs.find((r) => r.id === rung.id)?.cells?.["0-2"]).toBeUndefined();
    expect(blocked.consoleMessages[blocked.consoleMessages.length - 1]?.type).toBe("warning");

    const moved = reducer(blocked, {
      type: "MOVE_SLOT_CURSOR",
      payload: { rungId: rung.id, rowDelta: 0, colDelta: 1 },
    });
    expect(moved.selectedSlot).toEqual({ rungId: rung.id, row: 0, col: 1 });
    expect(moved.selectedGridPoint).toEqual({ rungId: rung.id, x: 1, row: 0 });
  });

  test("monitoring mode blocks topology mutation but still allows slot navigation", () => {
    const project = createDefaultProject("Monitor Lock");
    const rung = project.rungs[0];
    const monitoringState = {
      ...makeBaseState(project),
      simMode: "monitoring",
      selectedRungId: rung.id,
      selectedSlot: { rungId: rung.id, row: 0, col: 0 },
      selectedGridPoint: { rungId: rung.id, x: 0, row: 0 },
    };

    const blocked = reducer(monitoringState, {
      type: "INSERT_HORIZONTAL_LINK",
      payload: { rungId: rung.id, row: 0, col: 0, direction: 1 },
    });
    const wire = blocked.currentProject.rungs.find((r) => r.id === rung.id)?.wireSegments || [];
    expect(wire.some((s) => s.orientation === "H" && s.x === 0 && s.y === 0)).toBe(false);
    expect(blocked.consoleMessages[blocked.consoleMessages.length - 1]?.type).toBe("warning");

    const moved = reducer(blocked, {
      type: "MOVE_SLOT_CURSOR",
      payload: { rungId: rung.id, rowDelta: 0, colDelta: 1 },
    });
    expect(moved.selectedSlot).toEqual({ rungId: rung.id, row: 0, col: 1 });
  });

  test("APPLY_HARDWARE_SNAPSHOT updates X/Y/M/T/C, forced inputs, and scan count", () => {
    const project = createDefaultProject("Hardware Snapshot");
    const state = makeBaseState(project);
    const next = reducer(state, {
      type: "APPLY_HARDWARE_SNAPSHOT",
      payload: {
        scan: 77,
        x: { X0: true, X1: false },
        y: { Y0: true },
        m: { M0: true },
        forced: { x: { X0: true } },
        t: { T0: { value: 10, preset: 100, done: false, running: true } },
        c: { C0: { value: 3, preset: 5, done: false } },
        fault: { active: false, code: "" },
      },
    });

    expect(next.scanCount).toBe(77);
    expect(next.simState.inputs.X0).toBe(true);
    expect(next.simState.outputs.Y0).toBe(true);
    expect(next.simState.memory.M0).toBe(true);
    expect(next.simState.forcedInputs.X0).toBe(true);
    expect(next.simState.timers.T0).toEqual({
      value: 10,
      preset: 100,
      done: false,
      running: true,
    });
    expect(next.simState.counters.C0).toEqual({
      value: 3,
      preset: 5,
      done: false,
      prevInput: false,
    });
  });

  test("manual forcing is blocked while monitoring", () => {
    const project = createDefaultProject("Monitor Force Block");
    const state = {
      ...makeBaseState(project),
      simMode: "monitoring",
      simState: {
        ...makeBaseState(project).simState,
        inputs: { X0: false },
      },
    };

    const next = reducer(state, { type: "TOGGLE_INPUT", payload: "X0" });
    expect(next.simState.inputs.X0).toBe(false);
    expect(next.consoleMessages[next.consoleMessages.length - 1]?.type).toBe("warning");
  });

  test("RESET_SIMULATION keeps retentive M/C ranges and clears others", () => {
    const project = createDefaultProject("Retentive Reset");
    project.runtimeSettings = {
      uploadFqbn: "arduino:avr:uno",
      watchdog: { enabled: false, timeoutMs: 1000 },
      inputFilter: { defaultDebounceMs: 0, overrides: {} },
      retentive: {
        enabled: true,
        mRanges: [{ start: 0, end: 1 }],
        cRanges: [{ start: 0, end: 0 }],
        writeThrottleMs: 2000,
      },
    };
    const state = {
      ...makeBaseState(project),
      simMode: "running",
      scanCount: 9,
      prevSimPower: { a: true },
      simState: {
        inputs: { X0: true },
        outputs: { Y0: true },
        analogs: { A0: 123 },
        filteredInputs: { X0: true },
        memory: { M0: true, M1: false, M3: true },
        timers: { T0: { value: 50, preset: 100, done: false, running: true } },
        counters: {
          C0: { value: 7, preset: 5, done: true, prevInput: true },
          C2: { value: 2, preset: 5, done: false, prevInput: false },
        },
        registers: { D0: 42 },
        inputFilters: { X0: { stableValue: true } },
        fault: { active: false, code: "" },
      },
    };

    const next = reducer(state, { type: "RESET_SIMULATION" });
    expect(next.simMode).toBe("stopped");
    expect(next.scanCount).toBe(0);
    expect(next.prevSimPower).toEqual({});
    expect(next.simState.outputs).toEqual({});
    expect(next.simState.memory).toEqual({ M0: true, M1: false });
    expect(next.simState.counters.C0?.value).toBe(7);
    expect(next.simState.counters.C0?.done).toBe(true);
    expect(next.simState.counters.C2).toBeUndefined();
  });
});
