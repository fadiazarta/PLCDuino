import {
  buildRungExecutionModel,
  evaluateRungPower,
  extractConditionPaths,
} from "@/lib/rungExecutionModel";

function makeSimState({ inputs = {}, outputs = {}, memory = {}, timers = {}, counters = {} } = {}) {
  return {
    inputs,
    outputs,
    memory,
    timers,
    counters,
    analogs: {},
    registers: {},
  };
}

describe("rungExecutionModel", () => {
  test("evaluates series contacts on a new rung correctly", () => {
    const rung = {
      id: "r-series",
      number: 0,
      comment: "",
      numBranches: 0,
      branchConnections: [],
      wireSegments: [],
      cells: {
        "0-0": { id: "c1", type: "NO", address: "X0", row: 0, col: 0, params: {} },
        "0-1": { id: "c2", type: "NO", address: "X1", row: 0, col: 1, params: {} },
        "0-6": { id: "o1", type: "COIL", address: "Y0", row: 0, col: 6, params: {} },
      },
    };
    const model = buildRungExecutionModel(rung);

    const on = evaluateRungPower(model, makeSimState({ inputs: { X0: true, X1: true } }));
    expect(on.rungPowered).toBe(true);
    expect(on.outputPowerByCellKey["0-6"]).toBe(true);

    const off = evaluateRungPower(model, makeSimState({ inputs: { X0: true, X1: false } }));
    expect(off.rungPowered).toBe(false);
    expect(off.outputPowerByCellKey["0-6"]).toBe(false);
  });

  test("evaluates 1-level parallel logic as OR path", () => {
    const rung = {
      id: "r-parallel",
      number: 1,
      comment: "",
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
    const model = buildRungExecutionModel(rung);

    const caseA = evaluateRungPower(model, makeSimState({ inputs: { X0: false, X1: true, X2: true } }));
    expect(caseA.outputPowerByCellKey["0-6"]).toBe(true);

    const caseB = evaluateRungPower(model, makeSimState({ inputs: { X0: true, X1: false, X2: true } }));
    expect(caseB.outputPowerByCellKey["0-6"]).toBe(true);

    const caseC = evaluateRungPower(model, makeSimState({ inputs: { X0: true, X1: true, X2: false } }));
    expect(caseC.outputPowerByCellKey["0-6"]).toBe(false);
  });

  test("disconnected branch contact does not energize output path", () => {
    const rung = {
      id: "r-disconnected",
      number: 2,
      comment: "",
      numBranches: 1,
      branchConnections: [],
      wireSegments: [],
      cells: {
        "0-0": { id: "m", type: "NO", address: "X0", row: 0, col: 0, params: {} },
        "1-2": { id: "floating", type: "NO", address: "X1", row: 1, col: 2, params: {} },
        "0-6": { id: "o", type: "COIL", address: "Y0", row: 0, col: 6, params: {} },
      },
    };
    const model = buildRungExecutionModel(rung);
    const state = makeSimState({ inputs: { X0: false, X1: true } });
    const result = evaluateRungPower(model, state);
    expect(result.outputPowerByCellKey["0-6"]).toBe(false);
    expect(model.diagnostics.some((d) => d.code === "floating_contacts")).toBe(true);
  });

  test("extractConditionPaths returns path sets from explicit ladder topology", () => {
    const rung = {
      id: "r-paths",
      number: 3,
      comment: "",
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
    const model = buildRungExecutionModel(rung);
    const { paths } = extractConditionPaths(model);
    const signatures = paths.map((p) => p.map((c) => c.address).sort().join("&")).sort();
    expect(signatures).toEqual(["X0&X2", "X1&X2"]);
  });
});
