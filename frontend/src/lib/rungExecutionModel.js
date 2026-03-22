import {
  dedupeWireSegments,
  maxWireRow,
  wireSegmentsFromBranchConnections,
  WIRE_ORIENTATION,
} from "@/lib/wiring";

const DEFAULT_NUM_COLS = 7;
const DEFAULT_MAX_ROWS = 12;

const CONTACT_TYPES = new Set(["NO", "NC"]);
const OUTPUT_TYPES = new Set(["COIL", "SET", "RESET", "KEEP", "TIMER", "COUNTER"]);

function toNodeKey(x, row) {
  return `${x}:${row}`;
}

function toEdgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function parseCellKey(cellKey) {
  const [rowStr, colStr] = String(cellKey || "").split("-");
  const row = Number(rowStr);
  const col = Number(colStr);
  if (!Number.isInteger(row) || !Number.isInteger(col)) return null;
  return { row, col };
}

function collectCellEntries(cells) {
  const entries = [];
  for (const [cellKey, el] of Object.entries(cells || {})) {
    if (!el || typeof el !== "object") continue;
    const parsed = parseCellKey(cellKey);
    const row = Number.isInteger(el.row) ? el.row : parsed?.row;
    const col = Number.isInteger(el.col) ? el.col : parsed?.col;
    if (!Number.isInteger(row) || !Number.isInteger(col)) continue;
    entries.push({ cellKey, row, col, element: el });
  }
  return entries;
}

function addEdge(edgeMap, from, to, edge) {
  const key = toEdgeKey(from, to);
  edgeMap.set(key, { ...edge, key, from, to });
}

function buildAdjacency(edgeMap) {
  const adjacency = new Map();
  for (const edge of edgeMap.values()) {
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
    if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
    adjacency.get(edge.from).push({ edge, next: edge.to });
    adjacency.get(edge.to).push({ edge, next: edge.from });
  }
  return adjacency;
}

export function readAddressValue(address, simState) {
  if (!address || !simState) return false;
  const prefix = String(address).charAt(0).toUpperCase();
  switch (prefix) {
    case "X":
      return !!simState.inputs?.[address];
    case "Y":
      return !!simState.outputs?.[address];
    case "M":
      return !!simState.memory?.[address];
    case "T":
      return !!simState.timers?.[address]?.done;
    case "C":
      return !!simState.counters?.[address]?.done;
    default:
      return false;
  }
}

function evaluateReachability(model, simState, contactsClosed = false) {
  const visited = new Set();
  const queue = [];
  for (const source of model.sourceNodeKeys) {
    visited.add(source);
    queue.push(source);
  }

  while (queue.length > 0) {
    const current = queue.shift();
    const links = model.adjacency.get(current) || [];
    for (const { edge, next } of links) {
      if (visited.has(next)) continue;
      if (edge.kind === "contact" && !contactsClosed) {
        const state = readAddressValue(edge.element.address, simState);
        const conductive = edge.element.type === "NO" ? state : !state;
        if (!conductive) continue;
      }
      visited.add(next);
      queue.push(next);
    }
  }
  return visited;
}

function deriveDiagnostics(model, topologyReachable) {
  const diagnostics = [];
  const isolatedContactAddrs = [];
  for (const contact of model.contacts) {
    if (!topologyReachable.has(contact.from) && !topologyReachable.has(contact.to)) {
      isolatedContactAddrs.push(contact.element.address || `${contact.row}-${contact.col}`);
    }
  }
  if (isolatedContactAddrs.length > 0) {
    diagnostics.push({
      level: "warning",
      code: "floating_contacts",
      message: `Contacts are not connected to a valid ladder path: ${isolatedContactAddrs.join(", ")}.`,
    });
  }

  let islandCount = 0;
  for (const seg of model.wireSegments) {
    const from =
      seg.orientation === WIRE_ORIENTATION.H
        ? toNodeKey(seg.x, seg.y)
        : toNodeKey(seg.x, seg.y);
    const to =
      seg.orientation === WIRE_ORIENTATION.H
        ? toNodeKey(seg.x + 1, seg.y)
        : toNodeKey(seg.x, seg.y + 1);
    if (!topologyReachable.has(from) && !topologyReachable.has(to)) {
      islandCount++;
    }
  }
  if (islandCount > 0) {
    diagnostics.push({
      level: "warning",
      code: "wire_islands",
      message: `${islandCount} wire segment(s) are disconnected from the active ladder supply path.`,
    });
  }

  const targetReachable = model.targetNodeKeys.some((k) => topologyReachable.has(k));
  if (!targetReachable) {
    diagnostics.push({
      level: "warning",
      code: "no_power_path",
      message: "No conductive path from left rail to output boundary was found in this rung topology.",
    });
  }

  const usesRowsAboveOne =
    model.maxRow > 1 ||
    model.wireSegments.some((s) =>
      s.orientation === WIRE_ORIENTATION.H ? s.y > 1 : s.y + 1 > 1
    ) ||
    model.cells.some((c) => c.row > 1);
  if (usesRowsAboveOne) {
    diagnostics.push({
      level: "warning",
      code: "topology_depth",
      message: "Topology uses branch rows above 1. MVP evaluator runs best-effort for this shape.",
    });
  }

  return diagnostics;
}

export function buildRungExecutionModel(rung, numCols = DEFAULT_NUM_COLS, maxRows = DEFAULT_MAX_ROWS) {
  const explicit = Array.isArray(rung?.wireSegments) ? rung.wireSegments : [];
  const fallback =
    explicit.length > 0 ? [] : wireSegmentsFromBranchConnections(rung?.branchConnections || [], numCols);
  const wireSegments = dedupeWireSegments([...explicit, ...fallback], numCols, maxRows);
  const cells = collectCellEntries(rung?.cells || {});
  const maxCellRow = cells.reduce((m, c) => Math.max(m, c.row), 0);
  const maxRowRaw = Math.max(0, Number(rung?.numBranches) || 0, maxWireRow(wireSegments), maxCellRow);
  const maxRow = Math.max(0, Math.min(maxRows, maxRowRaw));

  const edgeMap = new Map();
  const contacts = [];
  const outputs = [];

  for (let x = 0; x < numCols; x++) {
    addEdge(edgeMap, toNodeKey(x, 0), toNodeKey(x + 1, 0), {
      kind: "wire",
      orientation: WIRE_ORIENTATION.H,
      x,
      y: 0,
      source: "main",
    });
  }

  for (const seg of wireSegments) {
    if (seg.orientation === WIRE_ORIENTATION.H) {
      addEdge(edgeMap, toNodeKey(seg.x, seg.y), toNodeKey(seg.x + 1, seg.y), {
        kind: "wire",
        orientation: WIRE_ORIENTATION.H,
        x: seg.x,
        y: seg.y,
        source: "segment",
      });
    } else {
      addEdge(edgeMap, toNodeKey(seg.x, seg.y), toNodeKey(seg.x, seg.y + 1), {
        kind: "wire",
        orientation: WIRE_ORIENTATION.V,
        x: seg.x,
        y: seg.y,
        source: "segment",
      });
    }
  }

  for (const cell of cells) {
    const { row, col, cellKey, element } = cell;
    if (col < 0 || col >= numCols || row < 0 || row > maxRows) continue;
    const from = toNodeKey(col, row);
    const to = toNodeKey(col + 1, row);
    const edgeKey = toEdgeKey(from, to);

    if (CONTACT_TYPES.has(element.type)) {
      edgeMap.delete(edgeKey);
      const contactEdge = {
        kind: "contact",
        orientation: WIRE_ORIENTATION.H,
        x: col,
        y: row,
        cellKey,
        row,
        col,
        element,
        from,
        to,
      };
      addEdge(edgeMap, from, to, contactEdge);
      contacts.push(contactEdge);
      continue;
    }

    if (!edgeMap.has(edgeKey)) {
      addEdge(edgeMap, from, to, {
        kind: "wire",
        orientation: WIRE_ORIENTATION.H,
        x: col,
        y: row,
        source: "element",
        cellKey,
      });
    }

    if (OUTPUT_TYPES.has(element.type)) {
      outputs.push({
        cellKey,
        row,
        col,
        terminalNodeKey: from,
        element,
      });
    }
  }

  const sourceNodeKeys = [];
  for (let row = 0; row <= maxRow; row++) {
    sourceNodeKeys.push(toNodeKey(0, row));
  }

  const targetNodeKeys =
    outputs.length > 0
      ? [...new Set(outputs.map((o) => o.terminalNodeKey))]
      : [toNodeKey(numCols, 0)];

  const adjacency = buildAdjacency(edgeMap);

  const model = {
    rungId: rung?.id || null,
    numCols,
    maxRows,
    maxRow,
    wireSegments,
    cells,
    contacts,
    outputs,
    sourceNodeKeys,
    targetNodeKeys,
    edges: [...edgeMap.values()],
    adjacency,
  };

  const topologyReachable = evaluateReachability(model, null, true);
  model.topologyReachable = topologyReachable;
  model.diagnostics = deriveDiagnostics(model, topologyReachable);
  return model;
}

export function evaluateRungPower(model, simState) {
  const reachable = evaluateReachability(model, simState, false);
  const outputPowerByCellKey = {};
  for (const output of model.outputs) {
    outputPowerByCellKey[output.cellKey] = reachable.has(output.terminalNodeKey);
  }
  const rungPowered =
    model.outputs.length > 0
      ? Object.values(outputPowerByCellKey).some(Boolean)
      : reachable.has(toNodeKey(model.numCols, 0));
  return {
    rungPowered,
    outputPowerByCellKey,
    reachableNodeKeys: reachable,
    diagnostics: model.diagnostics,
  };
}

function canonicalizePathContacts(pathContacts) {
  const uniq = new Map();
  for (const c of pathContacts) {
    const address = String(c.element?.address || "").toUpperCase();
    const type = c.element?.type === "NC" ? "NC" : "NO";
    const sig = `${c.row}-${c.col}-${type}-${address}`;
    if (uniq.has(sig)) continue;
    uniq.set(sig, {
      signature: sig,
      address,
      type,
      inverted: type === "NC",
      row: c.row,
      col: c.col,
      cellKey: c.cellKey,
    });
  }
  return [...uniq.values()].sort((a, b) => a.row - b.row || a.col - b.col || a.address.localeCompare(b.address));
}

export function extractConditionPaths(model, maxPaths = 256) {
  const targetSet = new Set(model.targetNodeKeys || []);
  const results = [];
  const dedupe = new Set();
  let truncated = false;

  function walk(nodeKey, visited, contactsTrail) {
    if (results.length >= maxPaths) {
      truncated = true;
      return;
    }
    if (targetSet.has(nodeKey)) {
      const canonical = canonicalizePathContacts(contactsTrail);
      const key = canonical.map((c) => c.signature).join("|") || "__TRUE__";
      if (!dedupe.has(key)) {
        dedupe.add(key);
        results.push(canonical);
      }
      return;
    }

    const links = model.adjacency.get(nodeKey) || [];
    for (const { edge, next } of links) {
      if (visited.has(next)) continue;
      const nextTrail = edge.kind === "contact" ? [...contactsTrail, edge] : contactsTrail;
      visited.add(next);
      walk(next, visited, nextTrail);
      visited.delete(next);
      if (truncated) return;
    }
  }

  for (const source of model.sourceNodeKeys || []) {
    const visited = new Set([source]);
    walk(source, visited, []);
    if (truncated) break;
  }

  const diagnostics = [];
  if (truncated) {
    diagnostics.push({
      level: "warning",
      code: "path_truncated",
      message: `Condition path search truncated at ${maxPaths} paths. Simplify rung topology for deterministic compile output.`,
    });
  }

  return { paths: results, diagnostics };
}
