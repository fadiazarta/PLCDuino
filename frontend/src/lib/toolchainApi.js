const BACKEND_BASE = (process.env.REACT_APP_BACKEND_URL || "").replace(/\/$/, "");
const API_BASE = BACKEND_BASE ? `${BACKEND_BASE}/api` : "/api";

function normalizeApiError(path, status, payload, text) {
  const detail = payload?.detail || payload?.message || text || `HTTP ${status}`;
  const raw = String(detail || "");
  if (raw.includes("Cannot POST /api/") || raw.includes("Cannot GET /api/")) {
    return [
      `Backend API tidak terhubung untuk endpoint ${path}.`,
      `Request saat ini menuju ${API_BASE}${path}.`,
      "Pastikan backend FastAPI berjalan dan REACT_APP_BACKEND_URL/proxy dev sudah benar.",
    ].join(" ");
  }
  return raw;
}

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { raw: text };
  }

  if (!response.ok) {
    throw new Error(normalizeApiError(path, response.status, payload, text));
  }

  return payload;
}

export function getToolchainStatus() {
  return request("/toolchain/status", { method: "GET" });
}

export function listBoards() {
  return request("/boards", { method: "GET" });
}

export function listPorts() {
  return request("/ports", { method: "GET" });
}

export function buildSketch(payload) {
  return request("/build", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function uploadSketch(payload) {
  return request("/upload", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function watchSerial(payload) {
  return request("/serial/watch", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function startSerialSession(payload) {
  return request("/serial/session/start", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function pollSerialSession(payload) {
  return request("/serial/session/poll", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function stopSerialSession(payload) {
  return request("/serial/session/stop", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function sendSerialSession(payload) {
  return request("/serial/session/send", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export { API_BASE };
