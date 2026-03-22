import { useProject } from "@/store/ProjectContext";
import { LadderRung } from "@/components/editor/LadderRung";
import { validateAddress } from "@/lib/validation";
import { useRef, useState, useCallback, useEffect } from "react";
import { LINE_CONNECT_TOOL } from "@/lib/wiring";

const MAX_CONNECT_ROWS = 12;

const CONFIG = {
  LEFT_RAIL_X: 56,
  COL_WIDTH: 130,
  NUM_COLS: 7,
  RUNG_HEIGHT: 90,
  BRANCH_HEIGHT: 60,
  TOP_MARGIN: 35,
  RAIL_STROKE: 2,
  RUNG_NUM_WIDTH: 44,
};

export function isTypingEventTarget(target) {
  const activeTag = String(target?.tagName || "").toLowerCase();
  return (
    target?.isContentEditable ||
    activeTag === "input" ||
    activeTag === "textarea" ||
    activeTag === "select"
  );
}

export function isToggleContactShortcut(event) {
  if (!event) return false;
  if (event.ctrlKey || event.metaKey) return false;
  return String(event.key || "").toLowerCase() === "n";
}

function findElementAnchorInRungs(rungs, selectedElementId) {
  if (!selectedElementId) return null;
  for (const rung of rungs || []) {
    for (const el of Object.values(rung.cells || {})) {
      if (el?.id !== selectedElementId) continue;
      return {
        rungId: rung.id,
        row: Number(el.row) || 0,
        col: Number(el.col) || 0,
      };
    }
  }
  return null;
}

export function resolveKeyboardSelection({ rungs, selectedSlot, selectedElementId, selectedRungId }) {
  const selectedElementAnchor = findElementAnchorInRungs(rungs, selectedElementId);
  const rungId =
    selectedSlot?.rungId ||
    selectedElementAnchor?.rungId ||
    selectedRungId ||
    rungs?.[0]?.id;
  const cursor =
    selectedSlot && selectedSlot.rungId === rungId
      ? selectedSlot
      : selectedElementAnchor && selectedElementAnchor.rungId === rungId
        ? selectedElementAnchor
        : rungId
          ? { rungId, row: 0, col: 0 }
          : null;

  return { rungId, cursor };
}

export function resolveEditTargetElementId(rungs, rungId, cursor) {
  if (!rungId || !cursor) return null;
  const rung = (rungs || []).find((r) => r.id === rungId);
  if (!rung) return null;
  return rung.cells?.[`${cursor.row}-${cursor.col}`]?.id || null;
}

export const LadderCanvas = ({ rungPower = {} }) => {
  const { state, dispatch } = useProject();
  const {
    currentProject,
    selectedTool,
    selectedElementId,
    selectedRungId,
    selectedSlot,
    selectedGridPoint,
    simMode,
    simState,
  } = state;
  const svgRef = useRef(null);
  const containerRef = useRef(null);
  const inlineInputRef = useRef(null);
  const isDiagramLocked = simMode === "running" || simMode === "monitoring";

  // Inline address editor state
  const [editingCell, setEditingCell] = useState(null);
  // editingCell = { rungId, cellKey, cx, cy, address }

  const rungs = currentProject?.rungs || [];

  const rightRailX = CONFIG.LEFT_RAIL_X + CONFIG.NUM_COLS * CONFIG.COL_WIDTH;
  const canvasWidth = rightRailX + 40;

  // Calculate total canvas height
  let totalHeight = CONFIG.TOP_MARGIN;
  const rungPositions = [];
  for (const rung of rungs) {
    const branches = rung.numBranches || 0;
    const height = CONFIG.RUNG_HEIGHT + branches * CONFIG.BRANCH_HEIGHT;
    rungPositions.push({ y: totalHeight, height });
    totalHeight += height;
  }
  totalHeight += 40;

  // Auto-focus the inline input when editing starts
  useEffect(() => {
    if (editingCell && inlineInputRef.current) {
      inlineInputRef.current.focus();
      inlineInputRef.current.select();
    }
  }, [editingCell]);

  // Compute element center coordinates for inline editor
  const getElementCenter = useCallback(
    (rungId, col, row) => {
      const rungIdx = rungs.findIndex((r) => r.id === rungId);
      if (rungIdx < 0) return null;
      const pos = rungPositions[rungIdx];
      if (!pos) return null;
      const baseY = pos.y + CONFIG.RUNG_HEIGHT / 2;
      const cx = CONFIG.LEFT_RAIL_X + col * CONFIG.COL_WIDTH + CONFIG.COL_WIDTH / 2;
      const cy = row === 0 ? baseY : baseY + row * CONFIG.BRANCH_HEIGHT;
      return { cx, cy };
    },
    [rungs, rungPositions]
  );

  // Open inline editor for a cell
  const openInlineEditor = useCallback(
    (rungId, cellKey) => {
      if (isDiagramLocked) return;
      const rung = rungs.find((r) => r.id === rungId);
      const el = rung?.cells?.[cellKey];
      if (!el) return;
      const center = getElementCenter(rungId, el.col, el.row);
      if (!center) return;
      setEditingCell({
        rungId,
        cellKey,
        cx: center.cx,
        cy: center.cy,
        address: el.address,
      });
    },
    [rungs, getElementCenter, isDiagramLocked]
  );

  // Commit inline address change
  const commitInlineEdit = useCallback(() => {
    if (!editingCell) return;
    if (isDiagramLocked) {
      setEditingCell(null);
      return;
    }
    const addr = editingCell.address.toUpperCase().trim();
    if (addr) {
      dispatch({
        type: "UPDATE_ELEMENT",
        payload: { rungId: editingCell.rungId, cellKey: editingCell.cellKey, changes: { address: addr } },
      });
    }
    setEditingCell(null);
  }, [editingCell, dispatch, isDiagramLocked]);

  // Cancel inline edit
  const cancelInlineEdit = useCallback(() => {
    setEditingCell(null);
  }, []);

  const handleCellClick = useCallback(
    (rungId, col, row) => {
      // If inline editor is open, commit it first
      if (editingCell) {
        if (isDiagramLocked) cancelInlineEdit();
        else commitInlineEdit();
      }

      dispatch({ type: "SELECT_RUNG", payload: rungId });
      dispatch({ type: "SELECT_SLOT", payload: { rungId, row, col } });

      if (isDiagramLocked) {
        if (selectedTool === LINE_CONNECT_TOOL) {
          dispatch({
            type: "SELECT_GRID_POINT",
            payload: {
              rungId,
              x: Math.max(0, Math.min(col, CONFIG.NUM_COLS)),
              row: Math.max(0, Math.min(row, MAX_CONNECT_ROWS)),
            },
          });
        }
        dispatch({ type: "SELECT_ELEMENT", payload: null });
        return;
      }

      if (selectedTool === LINE_CONNECT_TOOL) {
        dispatch({
          type: "SELECT_GRID_POINT",
          payload: {
            rungId,
            x: Math.max(0, Math.min(col, CONFIG.NUM_COLS)),
            row: Math.max(0, Math.min(row, MAX_CONNECT_ROWS)),
          },
        });
        dispatch({ type: "SELECT_ELEMENT", payload: null });
        return;
      }

      if (!selectedTool) {
        dispatch({ type: "SELECT_ELEMENT", payload: null });
        return;
      }

      // Place element â€” enforce rules
      const isOutput = ["COIL", "SET", "RESET", "KEEP", "TIMER", "COUNTER"].includes(selectedTool);
      const outputCol = CONFIG.NUM_COLS - 1;
      if (isOutput && col !== outputCol) return;
      if (!isOutput && col === outputCol) return;

      const rung = rungs.find((r) => r.id === rungId);
      const key = `${row}-${col}`;
      if (rung?.cells?.[key]) {
        dispatch({ type: "REMOVE_ELEMENT", payload: { rungId, cellKey: key } });
      }

      dispatch({
        type: "PLACE_ELEMENT",
        payload: { rungId, col, row, type: selectedTool },
      });

      // Auto-open inline address editor on newly placed element
      setTimeout(() => {
        openInlineEditor(rungId, key);
      }, 120);
    },
    [selectedTool, rungs, dispatch, editingCell, commitInlineEdit, cancelInlineEdit, openInlineEditor, isDiagramLocked]
  );

  const handleGridPointClick = useCallback(
    (rungId, x, row) => {
      if (editingCell) {
        if (isDiagramLocked) cancelInlineEdit();
        else commitInlineEdit();
      }
      dispatch({ type: "SELECT_RUNG", payload: rungId });
      dispatch({
        type: "SELECT_GRID_POINT",
        payload: {
          rungId,
          x: Math.max(0, Math.min(x, CONFIG.NUM_COLS)),
          row: Math.max(0, Math.min(row, MAX_CONNECT_ROWS)),
        },
      });
      dispatch({
        type: "SELECT_SLOT",
        payload: {
          rungId,
          row: Math.max(0, Math.min(row, MAX_CONNECT_ROWS)),
          col: Math.max(0, Math.min(x, CONFIG.NUM_COLS - 1)),
        },
      });
      dispatch({ type: "SELECT_ELEMENT", payload: null });
    },
    [dispatch, editingCell, commitInlineEdit, cancelInlineEdit, isDiagramLocked]
  );

  useEffect(() => {
    if (isDiagramLocked && editingCell) {
      setEditingCell(null);
    }
  }, [isDiagramLocked, editingCell]);

  useEffect(() => {
    const handleWireKeys = (e) => {
      if (isTypingEventTarget(e.target)) return;

      const isArrow = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key);
      const withCtrl = e.ctrlKey || e.metaKey;
      const { rungId, cursor } = resolveKeyboardSelection({
        rungs,
        selectedSlot,
        selectedElementId,
        selectedRungId,
      });
      const rung = rungs.find((r) => r.id === rungId);
      if (!rung) return;
      if (!cursor) return;

      if (!selectedTool && isToggleContactShortcut(e)) {
        if (isDiagramLocked) {
          e.preventDefault();
          return;
        }
        dispatch({
          type: "TOGGLE_CONTACT_TYPE_AT_SLOT",
          payload: {
            rungId,
            row: cursor.row,
            col: cursor.col,
          },
        });
        e.preventDefault();
        return;
      }

      if (withCtrl && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        if (isDiagramLocked) {
          e.preventDefault();
          return;
        }
        const direction = e.key === "ArrowUp" ? -1 : 1;
        dispatch({
          type: "INSERT_VERTICAL_LINK",
          payload: {
            rungId,
            row: cursor.row,
            col: cursor.col,
            direction,
          },
        });
        e.preventDefault();
        return;
      }

      if (withCtrl && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        if (isDiagramLocked) {
          e.preventDefault();
          return;
        }
        const direction = e.key === "ArrowLeft" ? -1 : 1;
        dispatch({
          type: "INSERT_HORIZONTAL_LINK",
          payload: {
            rungId,
            row: cursor.row,
            col: cursor.col,
            direction,
          },
        });
        e.preventDefault();
        return;
      }

      if (!withCtrl && isArrow) {
        const rowDelta = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
        const colDelta = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        dispatch({
          type: "MOVE_SLOT_CURSOR",
          payload: {
            rungId,
            rowDelta,
            colDelta,
            row: cursor.row,
            col: cursor.col,
          },
        });
        e.preventDefault();
        return;
      }

      if (!withCtrl && e.key === "Enter") {
        if (isDiagramLocked) {
          e.preventDefault();
          return;
        }
        const targetElementId = resolveEditTargetElementId(rungs, rungId, cursor);
        if (targetElementId) {
          dispatch({ type: "SELECT_RUNG", payload: rungId });
          dispatch({ type: "SELECT_ELEMENT", payload: targetElementId });
          e.preventDefault();
        }
        return;
      }

      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedTool === LINE_CONNECT_TOOL &&
        selectedGridPoint?.rungId
      ) {
        if (isDiagramLocked) {
          e.preventDefault();
          return;
        }
        dispatch({
          type: "REMOVE_WIRES_AT_POINT",
          payload: {
            rungId: selectedGridPoint.rungId,
            point: { x: selectedGridPoint.x, row: selectedGridPoint.row },
          },
        });
        e.preventDefault();
      }
    };

    window.addEventListener("keydown", handleWireKeys);
    return () => window.removeEventListener("keydown", handleWireKeys);
  }, [dispatch, rungs, selectedElementId, selectedGridPoint, selectedRungId, selectedSlot, selectedTool, isDiagramLocked]);

  // Double-click opens inline editor on existing element
  const handleDoubleClick = useCallback(
    (rungId, col, row) => {
      if (isDiagramLocked) {
        dispatch({ type: "SELECT_RUNG", payload: rungId });
        dispatch({ type: "SELECT_SLOT", payload: { rungId, row, col } });
        dispatch({ type: "SELECT_ELEMENT", payload: null });
        return;
      }
      const rung = rungs.find((r) => r.id === rungId);
      const key = `${row}-${col}`;
      const el = rung?.cells?.[key];
      if (el) {
        dispatch({ type: "SELECT_RUNG", payload: rungId });
        dispatch({ type: "SELECT_SLOT", payload: { rungId, row, col } });
        dispatch({ type: "SELECT_ELEMENT", payload: el.id });
        openInlineEditor(rungId, key);
      }
    },
    [rungs, dispatch, openInlineEditor, isDiagramLocked]
  );

  const handleWheel = useCallback((e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
    }
  }, []);

  // Commit on blur, but not if focus moved to a related element
  const handleInlineBlur = useCallback(
    (e) => {
      // If focus stays inside the overlay, don't commit
      const related = e.relatedTarget;
      if (related && e.currentTarget?.parentNode?.contains(related)) return;
      commitInlineEdit();
    },
    [commitInlineEdit]
  );

  // Inline editor key handler
  const handleInlineKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitInlineEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelInlineEdit();
    } else if (e.key === "Tab") {
      e.preventDefault();
      commitInlineEdit();
    }
  };

  // Inline input validation styling
  const inlineValidation = editingCell
          ? validateAddress(editingCell.address, currentProject?.boardTarget || "nano")
    : null;

  return (
    <div
      className="editor-canvas ladder-canvas-container"
      ref={containerRef}
      onWheel={handleWheel}
      style={{ cursor: selectedTool && !isDiagramLocked ? "crosshair" : "default" }}
      data-testid="ladder-canvas"
    >
      {/* Inner wrapper so the overlay scrolls with the SVG */}
      <div style={{ position: "relative", display: "inline-block" }}>
        <svg
          ref={svgRef}
          width={canvasWidth}
          height={totalHeight}
          viewBox={`0 0 ${canvasWidth} ${totalHeight}`}
          style={{ minWidth: canvasWidth, minHeight: totalHeight }}
        >
          {/* Left Rail — bus bar */}
          <line
            x1={CONFIG.LEFT_RAIL_X}
            y1={CONFIG.TOP_MARGIN - 4}
            x2={CONFIG.LEFT_RAIL_X}
            y2={totalHeight - 16}
            stroke="#1F2937"
            strokeWidth={CONFIG.RAIL_STROKE}
            strokeLinecap="round"
            data-testid="left-rail"
          />
          {/* Right Rail — bus bar */}
          <line
            x1={rightRailX}
            y1={CONFIG.TOP_MARGIN - 4}
            x2={rightRailX}
            y2={totalHeight - 16}
            stroke="#1F2937"
            strokeWidth={CONFIG.RAIL_STROKE}
            strokeLinecap="round"
            data-testid="right-rail"
          />

          {/* L+ and L- labels */}
          <text x={CONFIG.LEFT_RAIL_X} y={CONFIG.TOP_MARGIN - 10} textAnchor="middle" fontSize="10" fontFamily="'Barlow', sans-serif" fontWeight="600" fill="#374151">
            L+
          </text>
          <text x={rightRailX} y={CONFIG.TOP_MARGIN - 10} textAnchor="middle" fontSize="10" fontFamily="'Barlow', sans-serif" fontWeight="600" fill="#374151">
            L-
          </text>

          {/* Rungs */}
          {rungs.map((rung, i) => (
            <LadderRung
              key={rung.id}
              rung={rung}
              config={CONFIG}
              position={rungPositions[i]}
              rightRailX={rightRailX}
              onCellClick={handleCellClick}
              onDoubleClick={handleDoubleClick}
              selectedElementId={selectedElementId}
              selectedRungId={selectedRungId}
              selectedSlot={selectedSlot}
              selectedTool={selectedTool}
              selectedGridPoint={selectedGridPoint}
              isSimulating={simMode !== "stopped"}
              rungEnergized={!!rungPower[rung.id]}
              simState={simState}
              onGridPointClick={handleGridPointClick}
            />
          ))}
        </svg>

        {/* â”€â”€ Inline Address Editor Overlay â”€â”€ */}
        {editingCell && (
          <div
            className="address-edit-overlay"
            style={{
              position: "absolute",
              left: `${editingCell.cx - 48}px`,
              top: `${editingCell.cy - 42}px`,
              zIndex: 50,
            }}
            data-testid="inline-address-editor"
          >
            <input
              ref={inlineInputRef}
              className="address-edit-input"
              value={editingCell.address}
              onChange={(e) =>
                setEditingCell((prev) => (prev ? { ...prev, address: e.target.value.toUpperCase() } : null))
              }
              onKeyDown={handleInlineKeyDown}
              onBlur={handleInlineBlur}
              spellCheck={false}
              autoComplete="off"
              style={{
                borderColor: inlineValidation?.valid ? "#16A34A" : editingCell.address.length > 0 ? "#EF4444" : "#D1D5DB",
              }}
              data-testid="inline-address-input"
            />
            <div className="address-edit-hint">
              {inlineValidation?.valid ? (
                <span className="text-green-600">{inlineValidation.label} #{inlineValidation.number}</span>
              ) : editingCell.address.length > 0 ? (
                <span className="text-red-500">{inlineValidation?.error}</span>
              ) : (
                <span>X0 Y0 M0 T0 C0 D0</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

