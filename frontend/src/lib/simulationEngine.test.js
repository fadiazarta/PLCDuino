import { runScan } from "@/lib/simulationEngine";

function makeState(overrides = {}) {
  return {
    inputs: {},
    outputs: {},
    analogs: {},
    filteredInputs: {},
    memory: {},
    timers: {},
    counters: {},
    registers: {},
    inputFilters: {},
    fault: { active: false, code: "" },
    ...overrides,
  };
}

describe("simulationEngine parity", () => {
  test("KEEP toggles only on rising edge", () => {
    const rung = {
      id: "r-keep",
      number: 0,
      comment: "KEEP edge",
      numBranches: 0,
      branchConnections: [],
      wireSegments: [],
      cells: {
        "0-0": { id: "in", type: "NO", address: "X0", row: 0, col: 0, params: {} },
        "0-6": { id: "k", type: "KEEP", address: "M0", row: 0, col: 6, params: {} },
      },
    };

    let simState = makeState();
    let prev = {};

    ({ newState: simState, newPrevPower: prev } = runScan([rung], { ...simState, inputs: { X0: false } }, prev));
    expect(simState.memory.M0).toBeUndefined();

    ({ newState: simState, newPrevPower: prev } = runScan([rung], { ...simState, inputs: { X0: true } }, prev));
    expect(simState.memory.M0).toBe(true);

    ({ newState: simState, newPrevPower: prev } = runScan([rung], { ...simState, inputs: { X0: true } }, prev));
    expect(simState.memory.M0).toBe(true);

    ({ newState: simState, newPrevPower: prev } = runScan([rung], { ...simState, inputs: { X0: false } }, prev));
    expect(simState.memory.M0).toBe(true);

    ({ newState: simState } = runScan([rung], { ...simState, inputs: { X0: true } }, prev));
    expect(simState.memory.M0).toBe(false);
  });

  test("TIMER uses milliseconds based on scanMs", () => {
    const rung = {
      id: "r-timer",
      number: 0,
      comment: "timer ms",
      numBranches: 0,
      branchConnections: [],
      wireSegments: [],
      cells: {
        "0-0": { id: "in", type: "NO", address: "X0", row: 0, col: 0, params: {} },
        "0-6": {
          id: "t",
          type: "TIMER",
          address: "T0",
          row: 0,
          col: 6,
          params: { preset: 2, timeBase: 100 },
        },
      },
    };

    let simState = makeState();
    let prev = {};

    for (let i = 0; i < 3; i++) {
      ({ newState: simState, newPrevPower: prev } = runScan(
        [rung],
        { ...simState, inputs: { X0: true } },
        prev,
        { scanMs: 50 }
      ));
    }

    expect(simState.timers.T0.value).toBe(150);
    expect(simState.timers.T0.done).toBe(false);

    ({ newState: simState, newPrevPower: prev } = runScan(
      [rung],
      { ...simState, inputs: { X0: true } },
      prev,
      { scanMs: 50 }
    ));

    expect(simState.timers.T0.value).toBe(200);
    expect(simState.timers.T0.preset).toBe(200);
    expect(simState.timers.T0.done).toBe(true);

    ({ newState: simState } = runScan(
      [rung],
      { ...simState, inputs: { X0: false } },
      prev,
      { scanMs: 50 }
    ));
    expect(simState.timers.T0.value).toBe(0);
    expect(simState.timers.T0.done).toBe(false);
  });

  test("input debounce delays contact conduction until stable window is reached", () => {
    const rung = {
      id: "r-debounce",
      number: 0,
      comment: "debounce",
      numBranches: 0,
      branchConnections: [],
      wireSegments: [],
      cells: {
        "0-0": { id: "in", type: "NO", address: "X0", row: 0, col: 0, params: {} },
        "0-6": { id: "o", type: "COIL", address: "Y0", row: 0, col: 6, params: {} },
      },
    };

    let simState = makeState();
    let prev = {};
    const runtimeSettings = {
      inputFilter: {
        defaultDebounceMs: 100,
        overrides: {},
      },
    };

    ({ newState: simState, newPrevPower: prev } = runScan(
      [rung],
      { ...simState, inputs: { X0: true } },
      prev,
      { scanMs: 50, runtimeSettings }
    ));
    expect(simState.outputs.Y0).toBe(false);

    ({ newState: simState, newPrevPower: prev } = runScan(
      [rung],
      { ...simState, inputs: { X0: true } },
      prev,
      { scanMs: 50, runtimeSettings }
    ));
    expect(simState.outputs.Y0).toBe(true);
  });
});
