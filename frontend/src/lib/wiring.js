export const LINE_CONNECT_TOOL = "LINE_CONNECT";
export const WIRE_ORIENTATION = {
  H: "H", // (x,y) -> (x+1,y)
  V: "V", // (x,y) -> (x,y+1)
};

const DEFAULT_MAX_ROWS = 12;

export function wireKey(seg) {
  return `${seg.orientation}:${seg.x}:${seg.y}`;
}

export function normalizeWireSegment(seg, numCols, maxRows = DEFAULT_MAX_ROWS) {
  if (!seg || typeof seg !== "object") return null;
  if (seg.orientation !== WIRE_ORIENTATION.H && seg.orientation !== WIRE_ORIENTATION.V) return null;
  const x = Number(seg.x);
  const y = Number(seg.y);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;

  if (seg.orientation === WIRE_ORIENTATION.H) {
    if (x < 0 || x >= numCols) return null;
    if (y < 0 || y > maxRows) return null;
  } else {
    if (x < 0 || x > numCols) return null;
    if (y < 0 || y >= maxRows) return null;
  }

  return { orientation: seg.orientation, x, y };
}

export function dedupeWireSegments(segments, numCols, maxRows = DEFAULT_MAX_ROWS) {
  const uniq = new Map();
  for (const seg of segments || []) {
    const normalized = normalizeWireSegment(seg, numCols, maxRows);
    if (!normalized) continue;
    uniq.set(wireKey(normalized), normalized);
  }
  return [...uniq.values()];
}

export function segmentFromPoints(from, to, numCols, maxRows = DEFAULT_MAX_ROWS) {
  if (!from || !to) return null;
  const fx = Number(from.x);
  const fy = Number(from.row);
  const tx = Number(to.x);
  const ty = Number(to.row);
  if (![fx, fy, tx, ty].every(Number.isInteger)) return null;

  if (fy === ty && Math.abs(tx - fx) === 1) {
    return normalizeWireSegment(
      { orientation: WIRE_ORIENTATION.H, x: Math.min(fx, tx), y: fy },
      numCols,
      maxRows
    );
  }
  if (fx === tx && Math.abs(ty - fy) === 1) {
    return normalizeWireSegment(
      { orientation: WIRE_ORIENTATION.V, x: fx, y: Math.min(fy, ty) },
      numCols,
      maxRows
    );
  }
  return null;
}

export function maxWireRow(wireSegments) {
  let maxRow = 0;
  for (const seg of wireSegments || []) {
    if (seg.orientation === WIRE_ORIENTATION.H) {
      maxRow = Math.max(maxRow, seg.y);
    } else if (seg.orientation === WIRE_ORIENTATION.V) {
      maxRow = Math.max(maxRow, seg.y + 1);
    }
  }
  return maxRow;
}

export function wireSegmentsFromBranchConnections(branchConnections, numCols) {
  const out = [];
  for (const br of branchConnections || []) {
    const row = Number(br.branchRow);
    const startCol = Number(br.startCol);
    const endCol = Number(br.endCol);
    if (!Number.isInteger(row) || row < 1) continue;
    if (!Number.isInteger(startCol) || !Number.isInteger(endCol)) continue;

    const startX = Math.max(0, Math.min(startCol, numCols - 1));
    const endX = Math.max(startX + 1, Math.min(endCol + 1, numCols));

    for (let x = startX; x < endX; x++) {
      out.push({ orientation: WIRE_ORIENTATION.H, x, y: row });
    }
    for (let y = 0; y < row; y++) {
      out.push({ orientation: WIRE_ORIENTATION.V, x: startX, y });
      out.push({ orientation: WIRE_ORIENTATION.V, x: endX, y });
    }
  }
  return dedupeWireSegments(out, numCols);
}

function makeSegSet(wireSegments) {
  const set = new Set();
  for (const seg of wireSegments || []) set.add(wireKey(seg));
  return set;
}

function hasVerticalPathToRow(segSet, x, row) {
  for (let y = 0; y < row; y++) {
    if (!segSet.has(wireKey({ orientation: WIRE_ORIENTATION.V, x, y }))) return false;
  }
  return true;
}

function getHorizontalRunsAtRow(wireSegments, row) {
  const hXs = wireSegments
    .filter((s) => s.orientation === WIRE_ORIENTATION.H && s.y === row)
    .map((s) => s.x)
    .sort((a, b) => a - b);
  if (hXs.length === 0) return [];

  const runs = [];
  let start = hXs[0];
  let prev = hXs[0];
  for (let i = 1; i < hXs.length; i++) {
    const x = hXs[i];
    if (x === prev + 1) {
      prev = x;
      continue;
    }
    runs.push({ startX: start, endNodeX: prev + 1 });
    start = x;
    prev = x;
  }
  runs.push({ startX: start, endNodeX: prev + 1 });
  return runs;
}

export function deriveBranchConnectionsFromWireSegments(wireSegments, numCols) {
  const normalized = dedupeWireSegments(wireSegments, numCols);
  const segSet = makeSegSet(normalized);
  const maxRow = maxWireRow(normalized);
  const branches = [];

  for (let row = 1; row <= maxRow; row++) {
    const runs = getHorizontalRunsAtRow(normalized, row);
    if (runs.length === 0) continue;

    const verticalXs = [];
    for (let x = 0; x <= numCols; x++) {
      if (hasVerticalPathToRow(segSet, x, row)) verticalXs.push(x);
    }

    for (const run of runs) {
      const candidates = verticalXs.filter((x) => x >= run.startX && x <= run.endNodeX);
      if (candidates.length < 2) continue;
      const startX = candidates[0];
      const endX = candidates[candidates.length - 1];
      if (endX <= startX) continue;
      branches.push({
        startCol: startX,
        endCol: endX - 1,
        branchRow: row,
      });
    }
  }

  branches.sort((a, b) => a.branchRow - b.branchRow || a.startCol - b.startCol || a.endCol - b.endCol);
  return branches;
}

export function removeWireSegmentsAtPoint(wireSegments, point, numCols, maxRows = DEFAULT_MAX_ROWS) {
  if (!point) return wireSegments || [];
  const px = Number(point.x);
  const py = Number(point.row);
  if (!Number.isInteger(px) || !Number.isInteger(py)) return wireSegments || [];

  const filtered = (wireSegments || []).filter((seg) => {
    if (seg.orientation === WIRE_ORIENTATION.H) {
      return !(seg.y === py && (seg.x === px || seg.x + 1 === px));
    }
    if (seg.orientation === WIRE_ORIENTATION.V) {
      return !(seg.x === px && (seg.y === py || seg.y + 1 === py));
    }
    return true;
  });

  return dedupeWireSegments(filtered, numCols, maxRows);
}
