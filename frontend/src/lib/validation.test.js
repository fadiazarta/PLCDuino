import { validateAddress, validateProject } from "@/lib/validation";

function projectWithAddress(address, boardTarget = "uno") {
  return {
    schemaVersion: 2,
    id: "p1",
    name: "Validation",
    description: "",
    boardTarget,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    savedAt: Date.now(),
    rungs: [
      {
        id: "r1",
        number: 0,
        comment: "",
        numBranches: 0,
        branchConnections: [],
        wireSegments: [],
        cells: {
          "0-0": { id: "c1", type: "NO", address: "X0", row: 0, col: 0, params: {} },
          "0-6": { id: "o1", type: "COIL", address, row: 0, col: 6, params: {} },
        },
      },
    ],
  };
}

describe("validation board-aware checks", () => {
  test("validateAddress uses board-specific range", () => {
    expect(validateAddress("X8", "uno").valid).toBe(false);
    expect(validateAddress("X8", "mega").valid).toBe(true);
  });

  test("validateProject flags out-of-range hardware address on target board", () => {
    const uno = validateProject(projectWithAddress("Y5", "uno"));
    expect(uno.valid).toBe(false);
    expect(uno.errors.some((e) => e.level === "error")).toBe(true);

    const mega = validateProject(projectWithAddress("Y5", "mega"));
    expect(mega.valid).toBe(true);
  });

  test("validateProject rejects incompatible Nano uploadFqbn", () => {
    const project = projectWithAddress("Y0", "nano");
    project.runtimeSettings = {
      uploadFqbn: "arduino:avr:uno",
      watchdog: { enabled: false, timeoutMs: 1000 },
      inputFilter: { defaultDebounceMs: 0, overrides: {} },
      retentive: { enabled: false, mRanges: [], cRanges: [], writeThrottleMs: 2000 },
    };
    const result = validateProject(project);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => String(e.message).includes("uploadFqbn"))).toBe(true);
  });

  test("validateProject catches overlapping retentive ranges", () => {
    const project = projectWithAddress("Y0", "uno");
    project.runtimeSettings = {
      uploadFqbn: "arduino:avr:uno",
      watchdog: { enabled: false, timeoutMs: 1000 },
      inputFilter: { defaultDebounceMs: 0, overrides: {} },
      retentive: {
        enabled: true,
        mRanges: [{ start: 0, end: 2 }, { start: 2, end: 4 }],
        cRanges: [],
        writeThrottleMs: 2000,
      },
    };
    const result = validateProject(project);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => String(e.message).includes("overlapping ranges"))).toBe(true);
  });
});
