import { __TESTING__ } from "@/components/editor/LadderElement";

const { getElementColor, getElementBoxes } = __TESTING__;

describe("LadderElement contact color", () => {
  const simState = {
    inputs: { X0: true, X1: false },
    outputs: { Y0: true },
    memory: { M0: true },
    timers: { T0: { done: true } },
    counters: { C0: { done: false } },
  };

  test("NO contact follows address bit state even when rung is not energized", () => {
    const colorOn = getElementColor({ type: "NO", address: "X0" }, true, false, simState);
    const colorOff = getElementColor({ type: "NO", address: "X1" }, true, true, simState);
    expect(colorOn).toBe("#00CC00");
    expect(colorOff).toBe("#374151");
  });

  test("NC contact follows inverse address bit state even when rung is not energized", () => {
    const colorOn = getElementColor({ type: "NC", address: "X1" }, true, false, simState);
    const colorOff = getElementColor({ type: "NC", address: "X0" }, true, true, simState);
    expect(colorOn).toBe("#00CC00");
    expect(colorOff).toBe("#374151");
  });

  test("output elements follow address state in monitoring/sim, not rung energy fallback", () => {
    const coilOn = getElementColor({ type: "COIL", address: "Y0" }, true, false, simState);
    const coilOff = getElementColor({ type: "COIL", address: "Y1" }, true, true, simState);
    const timerOn = getElementColor({ type: "TIMER", address: "T0" }, true, false, simState);
    const counterOff = getElementColor({ type: "COUNTER", address: "C0" }, true, true, simState);

    expect(coilOn).toBe("#00CC00");
    expect(coilOff).toBe("#374151");
    expect(timerOn).toBe("#00CC00");
    expect(counterOff).toBe("#374151");
  });
});

describe("LadderElement geometry", () => {
  test("returns compact navigation box for contact elements", () => {
    const boxes = getElementBoxes({ type: "NO", cx: 100, cy: 200 });
    expect(boxes.navigationBox).toEqual({ x: 70, y: 176, width: 60, height: 48 });
    expect(boxes.selectionBox).toEqual({ x: 72, y: 178, width: 56, height: 44 });
  });

  test("returns slightly larger navigation box for coil outputs", () => {
    const contact = getElementBoxes({ type: "NO", cx: 100, cy: 200 });
    const coil = getElementBoxes({ type: "COIL", cx: 100, cy: 200 });
    const setCoil = getElementBoxes({ type: "SET", cx: 100, cy: 200 });

    expect(coil.navigationBox).toEqual({ x: 67, y: 174, width: 66, height: 52 });
    expect(setCoil.navigationBox).toEqual({ x: 67, y: 174, width: 66, height: 52 });
    expect(coil.navigationBox.width).toBeGreaterThan(contact.navigationBox.width);
    expect(coil.navigationBox.height).toBeGreaterThan(contact.navigationBox.height);
  });

  test("returns large navigation box for timer/counter blocks", () => {
    const timerBoxes = getElementBoxes({ type: "TIMER", cx: 100, cy: 200 });
    const counterBoxes = getElementBoxes({ type: "COUNTER", cx: 100, cy: 200 });
    expect(timerBoxes.navigationBox).toEqual({ x: 58, y: 160, width: 84, height: 80 });
    expect(counterBoxes.navigationBox).toEqual({ x: 58, y: 160, width: 84, height: 80 });
    expect(timerBoxes.hitBox).toEqual({ x: 56, y: 158, width: 88, height: 84 });
  });
});
