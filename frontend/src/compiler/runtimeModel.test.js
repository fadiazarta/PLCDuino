import { resolvePin } from "@/compiler/runtimeModel";

describe("runtimeModel board pin mapping", () => {
  test("nano maps X inputs to A0-A7 then D2-D3", () => {
    expect(resolvePin("X0", "nano")).toEqual({ pin: "A0", fn: "digitalRead" });
    expect(resolvePin("X7", "nano")).toEqual({ pin: "A7", fn: "digitalRead" });
    expect(resolvePin("X8", "nano")).toEqual({ pin: 2, fn: "digitalRead" });
    expect(resolvePin("X9", "nano")).toEqual({ pin: 3, fn: "digitalRead" });
    expect(resolvePin("X10", "nano")).toBeNull();
  });

  test("nano maps Y outputs to D4-D13", () => {
    expect(resolvePin("Y0", "nano")).toEqual({ pin: 4, fn: "digitalWrite" });
    expect(resolvePin("Y9", "nano")).toEqual({ pin: 13, fn: "digitalWrite" });
    expect(resolvePin("Y10", "nano")).toBeNull();
  });
});

