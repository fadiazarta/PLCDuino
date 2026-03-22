import { runScan } from "@/lib/simulationEngine";
import { compile } from "@/compiler/ladderCompiler";
import { CondKind } from "@/compiler/compilerIR";

function makeSimState(overrides = {}) {
  return {
    inputs: {},
    outputs: {},
    analogs: {},
    memory: {},
    timers: {},
    counters: {},
    registers: {},
    ...overrides,
  };
}

function evalCondition(node, values) {
  if (!node) return false;
  switch (node.kind) {
    case CondKind.FALSE:
      return false;
    case CondKind.TRUE:
      return true;
    case CondKind.CONTACT: {
      const raw = !!values[node.address];
      return node.inverted ? !raw : raw;
    }
    case CondKind.AND:
      return evalCondition(node.left, values) && evalCondition(node.right, values);
    case CondKind.OR:
      return evalCondition(node.left, values) || evalCondition(node.right, values);
    default:
      return false;
  }
}

describe("MVP acceptance scenarios", () => {
  test("start/stop latch scenario works end-to-end", () => {
    const rungs = [
      {
        id: "r0",
        number: 0,
        comment: "Start -> SET M0",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "s", type: "NO", address: "X0", row: 0, col: 0, params: {} },
          "0-6": { id: "set", type: "SET", address: "M0", row: 0, col: 6, params: {} },
        },
      },
      {
        id: "r1",
        number: 1,
        comment: "Stop -> RESET M0",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "st", type: "NO", address: "X1", row: 0, col: 0, params: {} },
          "0-6": { id: "rst", type: "RESET", address: "M0", row: 0, col: 6, params: {} },
        },
      },
      {
        id: "r2",
        number: 2,
        comment: "Drive output from M0",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "m", type: "NO", address: "M0", row: 0, col: 0, params: {} },
          "0-6": { id: "o", type: "COIL", address: "Y0", row: 0, col: 6, params: {} },
        },
      },
    ];

    let simState = makeSimState();
    let prev = {};

    ({ newState: simState, newPrevPower: prev } = runScan(rungs, { ...simState, inputs: { X0: false, X1: false } }, prev));
    expect(simState.outputs.Y0).toBe(false);

    ({ newState: simState, newPrevPower: prev } = runScan(rungs, { ...simState, inputs: { X0: true, X1: false } }, prev));
    expect(simState.memory.M0).toBe(true);
    expect(simState.outputs.Y0).toBe(true);

    ({ newState: simState, newPrevPower: prev } = runScan(rungs, { ...simState, inputs: { X0: false, X1: false } }, prev));
    expect(simState.memory.M0).toBe(true);
    expect(simState.outputs.Y0).toBe(true);

    ({ newState: simState } = runScan(rungs, { ...simState, inputs: { X0: false, X1: true } }, prev));
    expect(simState.memory.M0).toBe(false);
    expect(simState.outputs.Y0).toBe(false);
  });

  test("parallel OR branch scenario works and matches compiler condition", () => {
    const rung = {
      id: "r-or",
      number: 0,
      comment: "(X0 OR X1) AND X2",
      numBranches: 1,
      branchConnections: [],
      wireSegments: [
        { orientation: "V", x: 0, y: 0 },
        { orientation: "V", x: 1, y: 0 },
      ],
      cells: {
        "0-0": { id: "m", type: "NO", address: "X0", row: 0, col: 0, params: {} },
        "1-0": { id: "b", type: "NO", address: "X1", row: 1, col: 0, params: {} },
        "0-2": { id: "s", type: "NO", address: "X2", row: 0, col: 2, params: {} },
        "0-6": { id: "o", type: "COIL", address: "Y0", row: 0, col: 6, params: {} },
      },
    };
    const project = {
      schemaVersion: 2,
      id: "p-or",
      name: "Parallel OR",
      description: "",
      boardTarget: "uno",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      savedAt: Date.now(),
      rungs: [rung],
    };
    const program = compile(project);
    const compiledCond = program.scanCycle.executeLogic.rungs[0].condition;

    const vectors = [
      { X0: false, X1: true, X2: true, expect: true },
      { X0: true, X1: false, X2: true, expect: true },
      { X0: true, X1: true, X2: false, expect: false },
    ];

    let simState = makeSimState();
    let prev = {};
    for (const v of vectors) {
      const result = runScan([rung], { ...simState, inputs: { X0: v.X0, X1: v.X1, X2: v.X2 } }, prev);
      simState = result.newState;
      prev = result.newPrevPower;
      expect(simState.outputs.Y0).toBe(v.expect);
      expect(evalCondition(compiledCond, v)).toBe(v.expect);
    }
  });

  test("timer-counter chain scenario reaches done state after two pulses", () => {
    const rungs = [
      {
        id: "r0",
        number: 0,
        comment: "X0 drives TON T0",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "x0", type: "NO", address: "X0", row: 0, col: 0, params: {} },
          "0-6": {
            id: "t0",
            type: "TIMER",
            address: "T0",
            row: 0,
            col: 6,
            params: { preset: 2, timeBase: 100 },
          },
        },
      },
      {
        id: "r1",
        number: 1,
        comment: "T0 done pulses CNT C0",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "ct", type: "NO", address: "T0", row: 0, col: 0, params: {} },
          "0-6": {
            id: "c0",
            type: "COUNTER",
            address: "C0",
            row: 0,
            col: 6,
            params: { preset: 2 },
          },
        },
      },
      {
        id: "r2",
        number: 2,
        comment: "C0 done drives Y1",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "cc", type: "NO", address: "C0", row: 0, col: 0, params: {} },
          "0-6": { id: "out", type: "COIL", address: "Y1", row: 0, col: 6, params: {} },
        },
      },
    ];

    const inputSequence = [
      { X0: true },
      { X0: true },
      { X0: false },
      { X0: true },
      { X0: true },
    ];

    let simState = makeSimState();
    let prev = {};
    const snapshots = [];
    for (const inputs of inputSequence) {
      const result = runScan(rungs, { ...simState, inputs }, prev, { scanMs: 100 });
      simState = result.newState;
      prev = result.newPrevPower;
      snapshots.push({
        timer: { ...(simState.timers.T0 || {}) },
        counter: { ...(simState.counters.C0 || {}) },
        output: !!simState.outputs.Y1,
      });
    }

    expect(snapshots[1].timer.done).toBe(true);
    expect(snapshots[1].counter.value).toBe(1);
    expect(snapshots[1].output).toBe(false);
    expect(snapshots[4].counter.value).toBe(2);
    expect(snapshots[4].counter.done).toBe(true);
    expect(snapshots[4].output).toBe(true);
  });

  test("keep instruction toggles only on rising edge", () => {
    const rungs = [
      {
        id: "r0",
        number: 0,
        comment: "X0 KEEP M0",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "x0", type: "NO", address: "X0", row: 0, col: 0, params: {} },
          "0-6": { id: "k0", type: "KEEP", address: "M0", row: 0, col: 6, params: {} },
        },
      },
      {
        id: "r1",
        number: 1,
        comment: "M0 drives Y0",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "m0", type: "NO", address: "M0", row: 0, col: 0, params: {} },
          "0-6": { id: "y0", type: "COIL", address: "Y0", row: 0, col: 6, params: {} },
        },
      },
    ];

    const inputSequence = [
      { X0: false },
      { X0: true },
      { X0: true },
      { X0: false },
      { X0: true },
    ];

    let simState = makeSimState();
    let prev = {};
    const outputSeq = [];
    for (const inputs of inputSequence) {
      const result = runScan(rungs, { ...simState, inputs }, prev);
      simState = result.newState;
      prev = result.newPrevPower;
      outputSeq.push(!!simState.outputs.Y0);
    }

    expect(outputSeq).toEqual([false, true, true, true, false]);
  });
});
