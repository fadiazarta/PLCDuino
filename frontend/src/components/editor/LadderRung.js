import { LadderElement, getElementBoxes } from "@/components/editor/LadderElement";
import {
  LINE_CONNECT_TOOL,
  WIRE_ORIENTATION,
  dedupeWireSegments,
  wireKey,
  wireSegmentsFromBranchConnections,
} from "@/lib/wiring";
import { EDITABLE_BRANCH_MAX_ROW } from "@/lib/ladderEditingRules";

const OUTPUT_TYPES = ["COIL", "SET", "RESET", "KEEP", "TIMER", "COUNTER"];
const MAX_CONNECT_ROWS = 12;

export function getEmptySlotNavigationBox(cx, cy, colWidth) {
  return {
    x: cx - colWidth / 2 + 2,
    y: cy - 20,
    width: colWidth - 4,
    height: 40,
  };
}

function getPlacementVisual(selectedTool, canPlace) {
  if (!selectedTool) {
    return {
      fill: "transparent",
      stroke: "transparent",
      strokeWidth: "1",
      strokeDasharray: "none",
      cursor: "pointer",
    };
  }

  if (canPlace) {
    const isOutputTool = OUTPUT_TYPES.includes(selectedTool);
    return isOutputTool
      ? {
          fill: "rgba(217, 119, 6, 0.09)",
          stroke: "rgba(217, 119, 6, 0.5)",
          strokeWidth: "1.5",
          strokeDasharray: "5 3",
          cursor: "crosshair",
        }
      : {
          fill: "rgba(37, 99, 235, 0.08)",
          stroke: "rgba(37, 99, 235, 0.48)",
          strokeWidth: "1.5",
          strokeDasharray: "5 3",
          cursor: "crosshair",
        };
  }

  return {
    fill: "rgba(100, 116, 139, 0.02)",
    stroke: "rgba(100, 116, 139, 0.16)",
    strokeWidth: "1",
    strokeDasharray: "2 4",
    cursor: "not-allowed",
  };
}

export const LadderRung = ({
  rung,
  config,
  position,
  rightRailX,
  onCellClick,
  onDoubleClick,
  selectedElementId,
  selectedRungId,
  selectedSlot,
  selectedTool,
  selectedGridPoint,
  isSimulating,
  rungEnergized,
  simState,
  onGridPointClick,
}) => {
  const { LEFT_RAIL_X, COL_WIDTH, NUM_COLS, BRANCH_HEIGHT } = config;
  const baseY = position.y + config.RUNG_HEIGHT / 2;
  const isSelected = selectedRungId === rung.id;
  const isLineConnectMode = selectedTool === LINE_CONNECT_TOOL;

  const wireColor = isSimulating && rungEnergized ? "#00CC00" : "#374151";
  const wireStroke = isSimulating && rungEnergized ? 2 : 1.5;

  const explicitSegments = Array.isArray(rung.wireSegments) ? rung.wireSegments : [];
  const legacySegments =
    explicitSegments.length > 0
      ? []
      : wireSegmentsFromBranchConnections(rung.branchConnections || [], NUM_COLS);
  const wireSegments = dedupeWireSegments(
    [...explicitSegments, ...legacySegments],
    NUM_COLS,
    MAX_CONNECT_ROWS
  );

  const derivedMaxRow = wireSegments.reduce((maxV, seg) => {
    if (seg.orientation === WIRE_ORIENTATION.H) return Math.max(maxV, seg.y);
    if (seg.orientation === WIRE_ORIENTATION.V) return Math.max(maxV, seg.y + 1);
    return maxV;
  }, 0);
  const maxRow = Math.max(rung.numBranches || 0, derivedMaxRow);

  const rowToY = (row) => baseY + row * BRANCH_HEIGHT;
  const rowsForCells = Array.from({ length: maxRow }, (_, i) => i + 1);
  const rowsForGrid = Math.min(MAX_CONNECT_ROWS, Math.max(maxRow + 1, 1));
  const isActiveSlot = (row, col) =>
    selectedSlot?.rungId === rung.id &&
    selectedSlot?.row === row &&
    selectedSlot?.col === col;

  return (
    <g data-testid={`rung-${rung.number}`}>
      {isSelected && (
        <line
          x1={1}
          y1={position.y + 4}
          x2={1}
          y2={position.y + position.height - 4}
          stroke="#3B82F6"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}

      {/* Rung number — minimal chip design */}
      <rect
        x={4}
        y={baseY - 9}
        width={40}
        height={18}
        fill={isSelected ? "#EFF6FF" : "transparent"}
        stroke="none"
        rx="3"
      />
      <text
        x={24}
        y={baseY + 4}
        textAnchor="middle"
        fontSize="10"
        fontFamily="'JetBrains Mono', monospace"
        fontWeight={isSelected ? "700" : "500"}
        fill={isSelected ? "#2563EB" : "#9CA3AF"}
        letterSpacing="0.02em"
        data-testid={`rung-number-${rung.number}`}
      >
        {String(rung.number).padStart(3, "0")}
      </text>

      {rung.comment && (
        <text
          x={LEFT_RAIL_X + 8}
          y={position.y + 12}
          fontSize="10"
          fontFamily="'Inter', sans-serif"
          fill="#6B7280"
          fontStyle="italic"
        >
          // {rung.comment}
        </text>
      )}

      <line
        x1={LEFT_RAIL_X}
        y1={baseY}
        x2={rightRailX}
        y2={baseY}
        stroke={wireColor}
        strokeWidth={wireStroke}
      />

      {wireSegments.map((seg) => {
        if (seg.orientation === WIRE_ORIENTATION.H) {
          const y = rowToY(seg.y);
          const x1 = LEFT_RAIL_X + seg.x * COL_WIDTH;
          const x2 = LEFT_RAIL_X + (seg.x + 1) * COL_WIDTH;
          return (
            <line
              key={wireKey(seg)}
              x1={x1}
              y1={y}
              x2={x2}
              y2={y}
              stroke={wireColor}
              strokeWidth={wireStroke}
            />
          );
        }
        const x = LEFT_RAIL_X + seg.x * COL_WIDTH;
        const y1 = rowToY(seg.y);
        const y2 = rowToY(seg.y + 1);
        return (
          <line
            key={wireKey(seg)}
            x1={x}
            y1={y1}
            x2={x}
            y2={y2}
            stroke={wireColor}
            strokeWidth={wireStroke}
          />
        );
      })}

      {Array.from({ length: NUM_COLS }).map((_, col) => {
        const cx = LEFT_RAIL_X + col * COL_WIDTH + COL_WIDTH / 2;
        const cy = baseY;
        const key = `0-${col}`;
        const element = rung.cells?.[key];
        const isOutputCol = col === NUM_COLS - 1;
        const branchScopeOk = 0 <= EDITABLE_BRANCH_MAX_ROW;
        const canPlace = selectedTool
          ? (
            !isLineConnectMode &&
            branchScopeOk &&
            (OUTPUT_TYPES.includes(selectedTool) ? isOutputCol : !isOutputCol)
          )
          : true;
        const placementVisual = getPlacementVisual(selectedTool, canPlace);
        const activeNavBox = element
          ? getElementBoxes({ type: element.type, cx, cy }).navigationBox
          : getEmptySlotNavigationBox(cx, cy, COL_WIDTH);

        return (
          <g key={key}>
            {isActiveSlot(0, col) && (
              <rect
                x={activeNavBox.x}
                y={activeNavBox.y}
                width={activeNavBox.width}
                height={activeNavBox.height}
                fill="rgba(37, 99, 235, 0.04)"
                stroke="#93C5FD"
                strokeWidth="1"
                rx="3"
              />
            )}
            {element ? (
              <LadderElement
                element={element}
                cx={cx}
                cy={cy}
                colWidth={COL_WIDTH}
                isSelected={selectedElementId === element.id}
                isSimulating={isSimulating}
                isEnergized={rungEnergized}
                simState={simState}
                onClick={() => onCellClick(rung.id, col, 0)}
                onDoubleClick={() => onDoubleClick?.(rung.id, col, 0)}
                testId={`cell-${rung.number}-0-${col}`}
              />
            ) : (
              <rect
                x={cx - COL_WIDTH / 2 + 4}
                y={cy - 18}
                width={COL_WIDTH - 8}
                height={36}
                fill={placementVisual.fill}
                stroke={placementVisual.stroke}
                strokeWidth={placementVisual.strokeWidth}
                strokeDasharray={placementVisual.strokeDasharray}
                rx="1"
                style={{ cursor: placementVisual.cursor }}
                onClick={() => onCellClick(rung.id, col, 0)}
                data-testid={`cell-${rung.number}-0-${col}`}
              />
            )}
          </g>
        );
      })}

      {rowsForCells.map((row) =>
        Array.from({ length: NUM_COLS }).map((_, col) => {
          const cx = LEFT_RAIL_X + col * COL_WIDTH + COL_WIDTH / 2;
          const cy = rowToY(row);
          const key = `${row}-${col}`;
          const element = rung.cells?.[key];
          const isOutputCol = col === NUM_COLS - 1;
          const branchScopeOk = row <= EDITABLE_BRANCH_MAX_ROW;
          const canPlace = selectedTool
            ? (
              !isLineConnectMode &&
              branchScopeOk &&
              !OUTPUT_TYPES.includes(selectedTool) &&
              !isOutputCol
            )
            : true;
          const placementVisual = getPlacementVisual(selectedTool, canPlace);
          const activeNavBox = element
            ? getElementBoxes({ type: element.type, cx, cy }).navigationBox
            : getEmptySlotNavigationBox(cx, cy, COL_WIDTH);

          return (
            <g key={key}>
              {isActiveSlot(row, col) && (
                <rect
                  x={activeNavBox.x}
                  y={activeNavBox.y}
                  width={activeNavBox.width}
                  height={activeNavBox.height}
                  fill="rgba(37, 99, 235, 0.04)"
                  stroke="#93C5FD"
                  strokeWidth="1"
                  rx="3"
                />
              )}
              {element ? (
                <LadderElement
                  element={element}
                  cx={cx}
                  cy={cy}
                  colWidth={COL_WIDTH}
                  isSelected={selectedElementId === element.id}
                  isSimulating={isSimulating}
                  isEnergized={rungEnergized}
                  simState={simState}
                  onClick={() => onCellClick(rung.id, col, row)}
                  onDoubleClick={() => onDoubleClick?.(rung.id, col, row)}
                  testId={`cell-${rung.number}-${row}-${col}`}
                />
              ) : (
                <rect
                  x={cx - COL_WIDTH / 2 + 4}
                  y={cy - 18}
                  width={COL_WIDTH - 8}
                  height={36}
                  fill={placementVisual.fill}
                  stroke={placementVisual.stroke}
                  strokeWidth={placementVisual.strokeWidth}
                  strokeDasharray={placementVisual.strokeDasharray}
                  rx="1"
                  style={{ cursor: placementVisual.cursor }}
                  onClick={() => onCellClick(rung.id, col, row)}
                  data-testid={`cell-${rung.number}-${row}-${col}`}
                />
              )}
            </g>
          );
        })
      )}

      {isLineConnectMode && isSelected && onGridPointClick &&
        Array.from({ length: rowsForGrid + 1 }).map((_, row) =>
          Array.from({ length: NUM_COLS + 1 }).map((__, x) => {
            const cx = LEFT_RAIL_X + x * COL_WIDTH;
            const cy = rowToY(row);
            const active =
              selectedGridPoint?.rungId === rung.id &&
              selectedGridPoint?.x === x &&
              selectedGridPoint?.row === row;
            return (
              <g key={`gp-${row}-${x}`}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={10}
                  fill="transparent"
                  style={{ cursor: "crosshair" }}
                  onClick={() => onGridPointClick(rung.id, x, row)}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={active ? 4 : 2}
                  fill={active ? "#2563EB" : "rgba(37, 99, 235, 0.35)"}
                />
              </g>
            );
          })
        )}
    </g>
  );
};
