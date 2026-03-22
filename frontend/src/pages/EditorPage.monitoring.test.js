import { computeMonitoringRungPower } from "@/lib/monitoringRungPower";

describe("EditorPage monitoring rung power", () => {
  test("uses hardware snapshot state to compute rung energized map", () => {
    const rungId = "r-monitor-1";
    const rungs = [
      {
        id: rungId,
        number: 0,
        comment: "",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "c-x0", type: "NO", address: "X0", row: 0, col: 0, params: {} },
          "0-6": { id: "c-y9", type: "COIL", address: "Y9", row: 0, col: 6, params: {} },
        },
      },
    ];

    const onState = {
      inputs: { X0: true },
      outputs: { Y9: true },
      memory: {},
      timers: {},
      counters: {},
      analogs: {},
      registers: {},
    };
    const offState = {
      ...onState,
      inputs: { X0: false },
      outputs: { Y9: false },
    };

    expect(computeMonitoringRungPower(rungs, onState)).toEqual({ [rungId]: true });
    expect(computeMonitoringRungPower(rungs, offState)).toEqual({ [rungId]: false });
  });
});
