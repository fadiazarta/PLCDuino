import {
  isToggleContactShortcut,
  isTypingEventTarget,
  resolveEditTargetElementId,
  resolveKeyboardSelection,
} from "@/components/editor/LadderCanvas";

describe("resolveKeyboardSelection", () => {
  const rungs = [
    {
      id: "r1",
      cells: {
        "0-0": { id: "el-1", row: 0, col: 0 },
        "1-2": { id: "el-2", row: 1, col: 2 },
      },
    },
  ];

  test("prefers selectedSlot when available", () => {
    const result = resolveKeyboardSelection({
      rungs,
      selectedSlot: { rungId: "r1", row: 0, col: 1 },
      selectedElementId: "el-2",
      selectedRungId: "r1",
    });
    expect(result).toEqual({
      rungId: "r1",
      cursor: { rungId: "r1", row: 0, col: 1 },
    });
  });

  test("falls back to selected element anchor when selectedSlot is missing", () => {
    const result = resolveKeyboardSelection({
      rungs,
      selectedSlot: null,
      selectedElementId: "el-2",
      selectedRungId: "r1",
    });
    expect(result).toEqual({
      rungId: "r1",
      cursor: { rungId: "r1", row: 1, col: 2 },
    });
  });

  test("falls back to rung origin when no slot/element anchor exists", () => {
    const result = resolveKeyboardSelection({
      rungs,
      selectedSlot: null,
      selectedElementId: null,
      selectedRungId: "r1",
    });
    expect(result).toEqual({
      rungId: "r1",
      cursor: { rungId: "r1", row: 0, col: 0 },
    });
  });
});

describe("resolveEditTargetElementId", () => {
  const rungs = [
    {
      id: "r1",
      cells: {
        "0-0": { id: "el-1", row: 0, col: 0 },
        "1-2": { id: "el-2", row: 1, col: 2 },
      },
    },
  ];

  test("returns element id when cursor points at populated slot", () => {
    const id = resolveEditTargetElementId(rungs, "r1", { row: 1, col: 2 });
    expect(id).toBe("el-2");
  });

  test("returns null when cursor points to empty slot", () => {
    const id = resolveEditTargetElementId(rungs, "r1", { row: 0, col: 3 });
    expect(id).toBeNull();
  });
});

describe("contact toggle keyboard helpers", () => {
  test("accepts N key without ctrl/meta", () => {
    expect(isToggleContactShortcut({ key: "n", ctrlKey: false, metaKey: false })).toBe(true);
    expect(isToggleContactShortcut({ key: "N", ctrlKey: false, metaKey: false })).toBe(true);
  });

  test("ignores N key when ctrl/meta is pressed", () => {
    expect(isToggleContactShortcut({ key: "n", ctrlKey: true, metaKey: false })).toBe(false);
    expect(isToggleContactShortcut({ key: "n", ctrlKey: false, metaKey: true })).toBe(false);
  });

  test("typing targets are detected and should block editor shortcuts", () => {
    expect(isTypingEventTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingEventTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingEventTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingEventTarget({ isContentEditable: true })).toBe(true);
    expect(isTypingEventTarget({ tagName: "DIV", isContentEditable: false })).toBe(false);
  });
});
