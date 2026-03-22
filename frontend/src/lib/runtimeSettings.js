import { getBoardFqbn, isUploadFqbnCompatible } from "@/lib/boardProfiles";

export const DEFAULT_RUNTIME_SETTINGS = Object.freeze({
  uploadFqbn: "",
  watchdog: {
    enabled: false,
    timeoutMs: 1000,
  },
  inputFilter: {
    defaultDebounceMs: 0,
    overrides: {},
  },
  retentive: {
    enabled: false,
    mRanges: [],
    cRanges: [],
    writeThrottleMs: 2000,
  },
});

function parseMs(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.floor(num);
}

function normalizeRanges(ranges) {
  if (!Array.isArray(ranges)) return [];
  return ranges
    .map((range) => {
      const start = Number(range?.start);
      const end = Number(range?.end);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
        return null;
      }
      return { start, end };
    })
    .filter(Boolean);
}

function normalizeOverrides(overrides) {
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) return {};
  const out = {};
  for (const [addr, rawMs] of Object.entries(overrides)) {
    const key = String(addr || "").toUpperCase().trim();
    if (!/^X\d+$/.test(key)) continue;
    out[key] = parseMs(rawMs, 0);
  }
  return out;
}

export function normalizeRuntimeSettings(runtimeSettings, boardTarget = "nano") {
  const source = runtimeSettings || {};
  const uploadFqbnRaw = String(source.uploadFqbn || "").trim();
  const uploadFqbn = isUploadFqbnCompatible(boardTarget, uploadFqbnRaw)
    ? uploadFqbnRaw
    : getBoardFqbn(boardTarget);

  return {
    uploadFqbn,
    watchdog: {
      enabled: Boolean(source.watchdog?.enabled),
      timeoutMs: Math.max(250, parseMs(source.watchdog?.timeoutMs, DEFAULT_RUNTIME_SETTINGS.watchdog.timeoutMs)),
    },
    inputFilter: {
      defaultDebounceMs: parseMs(
        source.inputFilter?.defaultDebounceMs,
        DEFAULT_RUNTIME_SETTINGS.inputFilter.defaultDebounceMs
      ),
      overrides: normalizeOverrides(source.inputFilter?.overrides),
    },
    retentive: {
      enabled: Boolean(source.retentive?.enabled),
      mRanges: normalizeRanges(source.retentive?.mRanges),
      cRanges: normalizeRanges(source.retentive?.cRanges),
      writeThrottleMs: Math.max(
        200,
        parseMs(source.retentive?.writeThrottleMs, DEFAULT_RUNTIME_SETTINGS.retentive.writeThrottleMs)
      ),
    },
  };
}

export function getProjectRuntimeSettings(project) {
  const boardTarget = project?.boardTarget || "nano";
  const base = project?.runtimeSettings || {};
  if (!base.uploadFqbn && project?.uploadFqbn) {
    return normalizeRuntimeSettings({ ...base, uploadFqbn: project.uploadFqbn }, boardTarget);
  }
  return normalizeRuntimeSettings(base, boardTarget);
}

export function getProjectUploadFqbn(project) {
  const boardTarget = project?.boardTarget || "nano";
  const runtimeSettings = getProjectRuntimeSettings(project);
  return getBoardFqbn(boardTarget, runtimeSettings.uploadFqbn);
}

function addressIndex(address, prefix) {
  if (typeof address !== "string") return null;
  const addr = address.toUpperCase().trim();
  const match = addr.match(new RegExp(`^${prefix}(\\d+)$`));
  if (!match) return null;
  return Number.parseInt(match[1], 10);
}

export function isAddressInRanges(address, prefix, ranges) {
  const idx = addressIndex(address, prefix);
  if (!Number.isInteger(idx)) return false;
  for (const range of ranges || []) {
    if (idx >= range.start && idx <= range.end) return true;
  }
  return false;
}

export function isRetentiveAddress(address, runtimeSettings) {
  if (!runtimeSettings?.retentive?.enabled) return false;
  const prefix = String(address || "").charAt(0).toUpperCase();
  if (prefix === "M") {
    return isAddressInRanges(address, "M", runtimeSettings.retentive.mRanges);
  }
  if (prefix === "C") {
    return isAddressInRanges(address, "C", runtimeSettings.retentive.cRanges);
  }
  return false;
}
