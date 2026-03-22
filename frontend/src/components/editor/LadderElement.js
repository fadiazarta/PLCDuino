// SVG Ladder Element Symbols
// Contacts and coils sit directly ON the rung wire.
// A white backing rect "breaks" the wire behind each symbol
// so the symbol reads as an interruption in the circuit.

const ADDR_FONT = "'JetBrains Mono', monospace";
const LABEL_FONT = "'Inter', sans-serif";
const HEAD_FONT = "'Barlow', sans-serif";
const ADDR_COLOR = "#1D4ED8";
const LARGE_BLOCK_TYPES = new Set(["TIMER", "COUNTER"]);
const OUTPUT_COIL_TYPES = new Set(["COIL", "SET", "RESET", "KEEP"]);
const OUTPUT_STATE_TYPES = new Set(["COIL", "SET", "RESET", "KEEP", "TIMER", "COUNTER"]);

export function getElementBoxes({ type, cx, cy }) {
  const largeBlock = LARGE_BLOCK_TYPES.has(type);
  const outputCoil = OUTPUT_COIL_TYPES.has(type);
  const hitBox = largeBlock
    ? { x: cx - 44, y: cy - 42, width: 88, height: 84 }
    : { x: cx - 30, y: cy - 25, width: 60, height: 50 };
  const selectionBox = largeBlock
    ? { x: cx - 42, y: cy - 40, width: 84, height: 80 }
    : { x: cx - 28, y: cy - 22, width: 56, height: 44 };
  const navigationBox = largeBlock
    ? { x: cx - 42, y: cy - 40, width: 84, height: 80 }
    : outputCoil
      ? { x: cx - 33, y: cy - 26, width: 66, height: 52 }
      : { x: cx - 30, y: cy - 24, width: 60, height: 48 };

  return { hitBox, selectionBox, navigationBox };
}

function readAddressBit(address, simState) {
  if (!address) return false;
  const prefix = address?.charAt(0)?.toUpperCase();
  if (prefix === "X") return !!simState?.inputs?.[address];
  if (prefix === "Y") return !!simState?.outputs?.[address];
  if (prefix === "M") return !!simState?.memory?.[address];
  if (prefix === "T") return !!simState?.timers?.[address]?.done;
  if (prefix === "C") return !!simState?.counters?.[address]?.done;
  return false;
}

function getElementColor(element, isSimulating, isEnergized, simState) {
  if (!isSimulating) return "#374151";
  const type = element.type;

  if (type === "NO") {
    const val = readAddressBit(element.address, simState);
    return val ? "#00CC00" : "#374151";
  }
  if (type === "NC") {
    const val = readAddressBit(element.address, simState);
    return !val ? "#00CC00" : "#374151";
  }

  if (OUTPUT_STATE_TYPES.has(type)) {
    const val = readAddressBit(element.address, simState);
    return val ? "#00CC00" : "#374151";
  }

  return isEnergized ? "#00CC00" : "#374151";
}

export const __TESTING__ = {
  getElementColor,
  readAddressBit,
  getElementBoxes,
};

function formatTimerDuration(params) {
  const preset = params?.preset || 10;
  const timeBase = params?.timeBase || 100;
  const durationMs = preset * timeBase;
  // Treat bases >= 1000 ms as second-oriented entry.
  if (timeBase >= 1000) {
    const seconds = durationMs / 1000;
    const display = Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(2).replace(/\.?0+$/, "");
    return `${display} s`;
  }
  return `${durationMs} ms`;
}

/* ─── NO Contact ──  --|  |--  ─── */
function ContactNO({ cx, cy, color, address, label }) {
  const w = 16; // half-gap between bars
  const h = 13; // bar half-height
  return (
    <g>
      {/* Subtle backing pill card */}
      <rect x={cx - w - 4} y={cy - h - 2} width={(w + 4) * 2} height={(h + 2) * 2} rx="6" fill="rgba(0,0,0,0.012)" stroke="rgba(0,0,0,0.04)" strokeWidth="0.5" />
      {/* White backing to break the rung wire behind the gap */}
      <rect x={cx - w} y={cy - 1.5} width={w * 2} height={3} fill="#FAFAFA" />
      {/* Left bar */}
      <line x1={cx - w} y1={cy - h} x2={cx - w} y2={cy + h} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      {/* Right bar */}
      <line x1={cx + w} y1={cy - h} x2={cx + w} y2={cy + h} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      {/* Address pill badge */}
      {address && (
        <g>
          <rect x={cx - 16} y={cy - h - 16} width="32" height="13" rx="3" fill="rgba(29,78,216,0.06)" />
          <text x={cx} y={cy - h - 7} textAnchor="middle" fontSize="9.5" fontFamily={ADDR_FONT} fontWeight="600" fill={ADDR_COLOR}>
            {address}
          </text>
        </g>
      )}
      {label && (
        <text x={cx} y={cy + h + 12} textAnchor="middle" fontSize="8" fontFamily={LABEL_FONT} fill="#9CA3AF" letterSpacing="0.02em">
          {label}
        </text>
      )}
    </g>
  );
}

/* ─── NC Contact ──  --|/|--  ─── */
function ContactNC({ cx, cy, color, address, label }) {
  const w = 16;
  const h = 13;
  return (
    <g>
      {/* Subtle backing pill card */}
      <rect x={cx - w - 4} y={cy - h - 2} width={(w + 4) * 2} height={(h + 2) * 2} rx="6" fill="rgba(0,0,0,0.012)" stroke="rgba(0,0,0,0.04)" strokeWidth="0.5" />
      <rect x={cx - w} y={cy - 1.5} width={w * 2} height={3} fill="#FAFAFA" />
      <line x1={cx - w} y1={cy - h} x2={cx - w} y2={cy + h} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      <line x1={cx + w} y1={cy - h} x2={cx + w} y2={cy + h} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      {/* Diagonal slash — elegant 45° */}
      <line x1={cx - w + 3} y1={cy + h - 3} x2={cx + w - 3} y2={cy - h + 3} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      {/* Address pill badge */}
      {address && (
        <g>
          <rect x={cx - 16} y={cy - h - 16} width="32" height="13" rx="3" fill="rgba(29,78,216,0.06)" />
          <text x={cx} y={cy - h - 7} textAnchor="middle" fontSize="9.5" fontFamily={ADDR_FONT} fontWeight="600" fill={ADDR_COLOR}>
            {address}
          </text>
        </g>
      )}
      {label && (
        <text x={cx} y={cy + h + 12} textAnchor="middle" fontSize="8" fontFamily={LABEL_FONT} fill="#9CA3AF" letterSpacing="0.02em">
          {label}
        </text>
      )}
    </g>
  );
}

/* ─── Coil ──  --( )--  Modern circle design ─── */
function Coil({ cx, cy, color, address, label, letter = "" }) {
  const r = 13;
  return (
    <g>
      {/* White backing to break the wire behind the coil */}
      <rect x={cx - r} y={cy - 1.5} width={r * 2} height={3} fill="#FAFAFA" />
      {/* Modern full circle */}
      <circle cx={cx} cy={cy} r={r} fill="rgba(0,0,0,0.008)" stroke={color} strokeWidth="1.5" />
      {/* Inner subtle ring for depth */}
      <circle cx={cx} cy={cy} r={r - 3.5} fill="none" stroke={color} strokeWidth="0.3" opacity="0.25" />
      {letter && (
        <text x={cx} y={cy + 4} textAnchor="middle" fontSize="11" fontFamily={HEAD_FONT} fontWeight="700" fill={color}>
          {letter}
        </text>
      )}
      {/* Address pill badge */}
      {address && (
        <g>
          <rect x={cx - 16} y={cy - r - 16} width="32" height="13" rx="3" fill="rgba(29,78,216,0.06)" />
          <text x={cx} y={cy - r - 7} textAnchor="middle" fontSize="9.5" fontFamily={ADDR_FONT} fontWeight="600" fill={ADDR_COLOR}>
            {address}
          </text>
        </g>
      )}
      {label && (
        <text x={cx} y={cy + r + 13} textAnchor="middle" fontSize="8" fontFamily={LABEL_FONT} fill="#9CA3AF" letterSpacing="0.02em">
          {label}
        </text>
      )}
    </g>
  );
}

/* ─── Timer Block ──  --[TON]--  Modern card design ─── */
function TimerBlock({ cx, cy, color, address, label, params }) {
  const w = 78;
  const h = 72;
  const top = cy - h / 2;
  const left = cx - w / 2;
  const durationText = formatTimerDuration(params);
  return (
    <g>
      {/* Main card — rounded modern shape */}
      <rect x={left} y={top} width={w} height={h} fill="white" stroke={color} strokeWidth="1.5" rx="6" />
      {/* Header accent band — teal tint */}
      <rect x={left + 0.75} y={top + 0.75} width={w - 1.5} height="20" rx="5.25" fill="rgba(16,185,129,0.07)" />
      {/* Connector stubs */}
      <line x1={left - 6} y1={cy} x2={left} y2={cy} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      <line x1={left + w} y1={cy} x2={left + w + 6} y2={cy} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      {/* Dividers — dashed for modern feel */}
      <line x1={left + 4} y1={top + 21} x2={left + w - 4} y2={top + 21} stroke={color} strokeWidth="0.5" strokeDasharray="3 2" opacity="0.35" />
      <line x1={left + 4} y1={top + 46} x2={left + w - 4} y2={top + 46} stroke={color} strokeWidth="0.5" strokeDasharray="3 2" opacity="0.35" />
      {/* Value section tint */}
      <rect x={left + 0.75} y={top + 46.5} width={w - 1.5} height={h - 47.25} rx="0 0 5.25 5.25" fill="rgba(0,0,0,0.012)" />
      {/* Header text */}
      <text x={cx} y={top + 14} textAnchor="middle" fontSize="10" fontFamily={HEAD_FONT} fontWeight="700" fill="#0D9488" letterSpacing="0.06em">
        TIM
      </text>
      {/* Address */}
      <text x={cx} y={top + 37} textAnchor="middle" fontSize="13" fontFamily={ADDR_FONT} fontWeight="600" fill={ADDR_COLOR}>
        {address}
      </text>
      {/* Preset value */}
      <text x={cx} y={top + 61} textAnchor="middle" fontSize="10" fontFamily={ADDR_FONT} fontWeight="500" fill="#6B7280">
        {durationText}
      </text>
      {label && (
        <text x={cx} y={cy + h / 2 + 12} textAnchor="middle" fontSize="8" fontFamily={LABEL_FONT} fill="#9CA3AF" letterSpacing="0.02em">
          {label}
        </text>
      )}
    </g>
  );
}

/* ─── Counter Block ──  --[CNT]--  Modern card design ─── */
function CounterBlock({ cx, cy, color, address, label, params }) {
  const w = 78;
  const h = 72;
  const top = cy - h / 2;
  const left = cx - w / 2;
  const presetValue = params?.preset || 10;
  return (
    <g>
      {/* Main card — rounded modern shape */}
      <rect x={left} y={top} width={w} height={h} fill="white" stroke={color} strokeWidth="1.5" rx="6" />
      {/* Header accent band — blue tint */}
      <rect x={left + 0.75} y={top + 0.75} width={w - 1.5} height="20" rx="5.25" fill="rgba(59,130,246,0.07)" />
      {/* Connector stubs */}
      <line x1={left - 6} y1={cy} x2={left} y2={cy} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      <line x1={left + w} y1={cy} x2={left + w + 6} y2={cy} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      {/* Dividers — dashed for modern feel */}
      <line x1={left + 4} y1={top + 21} x2={left + w - 4} y2={top + 21} stroke={color} strokeWidth="0.5" strokeDasharray="3 2" opacity="0.35" />
      <line x1={left + 4} y1={top + 46} x2={left + w - 4} y2={top + 46} stroke={color} strokeWidth="0.5" strokeDasharray="3 2" opacity="0.35" />
      {/* Value section tint */}
      <rect x={left + 0.75} y={top + 46.5} width={w - 1.5} height={h - 47.25} rx="0 0 5.25 5.25" fill="rgba(0,0,0,0.012)" />
      {/* Header text */}
      <text x={cx} y={top + 14} textAnchor="middle" fontSize="10" fontFamily={HEAD_FONT} fontWeight="700" fill="#2563EB" letterSpacing="0.06em">
        CNT
      </text>
      {/* Address */}
      <text x={cx} y={top + 37} textAnchor="middle" fontSize="13" fontFamily={ADDR_FONT} fontWeight="600" fill={ADDR_COLOR}>
        {address}
      </text>
      {/* Preset value */}
      <text x={cx} y={top + 61} textAnchor="middle" fontSize="10" fontFamily={ADDR_FONT} fontWeight="500" fill="#6B7280">
        {presetValue}
      </text>
      {label && (
        <text x={cx} y={cy + h / 2 + 12} textAnchor="middle" fontSize="8" fontFamily={LABEL_FONT} fill="#9CA3AF" letterSpacing="0.02em">
          {label}
        </text>
      )}
    </g>
  );
}

export const LadderElement = ({
  element,
  cx,
  cy,
  colWidth,
  isSelected,
  isSimulating,
  isEnergized,
  simState,
  onClick,
  onDoubleClick,
  testId,
}) => {
  const color = getElementColor(element, isSimulating, isEnergized, simState);
  const { type, address, label, params } = element;
  const { hitBox, selectionBox } = getElementBoxes({ type, cx, cy });

  const renderSymbol = () => {
    switch (type) {
      case "NO":
        return <ContactNO cx={cx} cy={cy} color={color} address={address} label={label} />;
      case "NC":
        return <ContactNC cx={cx} cy={cy} color={color} address={address} label={label} />;
      case "COIL":
        return <Coil cx={cx} cy={cy} color={color} address={address} label={label} />;
      case "SET":
        return <Coil cx={cx} cy={cy} color={color} address={address} label={label} letter="S" />;
      case "RESET":
        return <Coil cx={cx} cy={cy} color={color} address={address} label={label} letter="R" />;
      case "KEEP":
        return <Coil cx={cx} cy={cy} color={color} address={address} label={label} letter="K" />;
      case "TIMER":
        return <TimerBlock cx={cx} cy={cy} color={color} address={address} label={label} params={params} />;
      case "COUNTER":
        return <CounterBlock cx={cx} cy={cy} color={color} address={address} label={label} params={params} />;
      default:
        return null;
    }
  };

  return (
    <g onClick={onClick} onDoubleClick={onDoubleClick} style={{ cursor: "pointer" }} data-testid={testId}>
      {/* Invisible hit target — ensures clicks register anywhere inside the element area */}
      <rect x={hitBox.x} y={hitBox.y} width={hitBox.width} height={hitBox.height} fill="transparent" />
      {/* Selection indicator — tight outline, not a card */}
      {isSelected && (
        <rect
          x={selectionBox.x}
          y={selectionBox.y}
          width={selectionBox.width}
          height={selectionBox.height}
          fill="rgba(59, 130, 246, 0.04)"
          stroke="#93C5FD"
          strokeWidth="1.5"
          rx="3"
        />
      )}
      {renderSymbol()}
    </g>
  );
};
