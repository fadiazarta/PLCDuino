import { compile } from "@/compiler/ladderCompiler";
import { buildRungExecutionModel, evaluateRungPower } from "@/lib/rungExecutionModel";
import { CondKind } from "@/compiler/compilerIR";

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

describe("ladderCompiler logic parity", () => {
  test("compiled condition matches simulator path evaluation for parallel rung", () => {
    const rung = {
      id: "r1",
      number: 0,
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

    const project = {
      schemaVersion: 2,
      id: "p1",
      name: "Parity",
      description: "",
      boardTarget: "uno",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      savedAt: Date.now(),
      rungs: [rung],
    };

    const program = compile(project);
    const compiledRung = program.scanCycle.executeLogic.rungs[0];
    const model = buildRungExecutionModel(rung);

    const vectors = [
      { X0: false, X1: false, X2: false },
      { X0: false, X1: true, X2: true },
      { X0: true, X1: false, X2: true },
      { X0: true, X1: true, X2: false },
      { X0: true, X1: true, X2: true },
    ];

    for (const vector of vectors) {
      const compiledValue = evalCondition(compiledRung.condition, vector);
      const sim = evaluateRungPower(model, {
        inputs: vector,
        outputs: {},
        memory: {},
        timers: {},
        counters: {},
        analogs: {},
        registers: {},
      });
      expect(compiledValue).toBe(sim.outputPowerByCellKey["0-6"]);
    }
  });
});
