import { getEmptySlotNavigationBox } from "@/components/editor/LadderRung";
import { __TESTING__ as elementTesting } from "@/components/editor/LadderElement";

const { getElementBoxes } = elementTesting;

describe("LadderRung navigation fallback geometry", () => {
  test("keeps thin slot navigation box for empty cell", () => {
    const box = getEmptySlotNavigationBox(200, 120, 130);
    expect(box).toEqual({ x: 137, y: 100, width: 126, height: 40 });
  });

  test("element navigation box can exceed empty slot fallback for large blocks", () => {
    const empty = getEmptySlotNavigationBox(200, 120, 130);
    const timer = getElementBoxes({ type: "TIMER", cx: 200, cy: 120 }).navigationBox;
    expect(timer.height).toBeGreaterThan(empty.height);
  });
});
