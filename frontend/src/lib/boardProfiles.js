export const BOARD_PROFILES = {
  uno: {
    label: "Arduino Uno",
    fqbn: "arduino:avr:uno",
    digital: 14,
    analog: 6,
    pwm: 6,
    reservedPins: [0, 1],
    layout: {
      inputBase: 2,
      inputMax: 8, // X0-X7
      outputBase: 10,
      outputMax: 4, // Y0-Y3
      analogBase: 0,
      analogMax: 6, // A0-A5
    },
  },
  mega: {
    label: "Arduino Mega 2560",
    fqbn: "arduino:avr:mega",
    digital: 54,
    analog: 16,
    pwm: 15,
    reservedPins: [0, 1],
    layout: {
      inputBase: 22,
      inputMax: 16, // X0-X15
      outputBase: 38,
      outputMax: 16, // Y0-Y15
      analogBase: 0,
      analogMax: 16, // A0-A15
    },
  },
  nano: {
    label: "Arduino Nano",
    fqbn: "arduino:avr:nano:cpu=atmega328",
    digital: 14,
    analog: 8,
    pwm: 6,
    reservedPins: [0, 1],
    layout: {
      // CX-style Nano profile:
      // X0-X9  -> A0-A7, D2, D3
      // Y0-Y9  -> D4-D13
      inputPins: ["A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7", 2, 3],
      inputMax: 10, // X0-X9
      outputPins: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
      outputMax: 10, // Y0-Y9
      analogBase: 0,
      analogMax: 8, // A0-A7
    },
  },
  leonardo: {
    label: "Arduino Leonardo",
    fqbn: "arduino:avr:leonardo",
    digital: 20,
    analog: 12,
    pwm: 7,
    reservedPins: [0, 1],
    layout: {
      inputBase: 2,
      inputMax: 10, // X0-X9
      outputBase: 12,
      outputMax: 8, // Y0-Y7
      analogBase: 0,
      analogMax: 12, // A0-A11
    },
  },
};

const BOARD_FAMILIES = {
  uno: "arduino:avr:uno",
  mega: "arduino:avr:mega",
  nano: "arduino:avr:nano",
  leonardo: "arduino:avr:leonardo",
};

export const NANO_UPLOAD_VARIANTS = [
  { label: "Nano (ATmega328P)", fqbn: "arduino:avr:nano:cpu=atmega328" },
  { label: "Nano (Old Bootloader)", fqbn: "arduino:avr:nano:cpu=atmega328old" },
];

export const DEFAULT_BOARD_TARGET = "nano";

export function getBoardProfile(boardTarget = DEFAULT_BOARD_TARGET) {
  return BOARD_PROFILES[boardTarget] || BOARD_PROFILES[DEFAULT_BOARD_TARGET];
}

function fqbnFamily(fqbn = "") {
  if (typeof fqbn !== "string") return "";
  const trimmed = fqbn.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(":");
  if (parts.length < 3) return trimmed;
  return `${parts[0]}:${parts[1]}:${parts[2]}`;
}

export function isUploadFqbnCompatible(boardTarget = DEFAULT_BOARD_TARGET, uploadFqbn = "") {
  const target = BOARD_PROFILES[boardTarget] ? boardTarget : DEFAULT_BOARD_TARGET;
  const candidate = String(uploadFqbn || "").trim();
  if (!candidate) return false;

  if (target === "nano") {
    return NANO_UPLOAD_VARIANTS.some((v) => v.fqbn === candidate);
  }

  return fqbnFamily(candidate) === BOARD_FAMILIES[target];
}

export function getBoardFqbn(boardTarget = DEFAULT_BOARD_TARGET, uploadFqbn = "") {
  if (isUploadFqbnCompatible(boardTarget, uploadFqbn)) return uploadFqbn.trim();
  const profile = getBoardProfile(boardTarget);
  if (boardTarget === "nano") return NANO_UPLOAD_VARIANTS[0].fqbn;
  return profile.fqbn;
}

export function normalizeToolchainBoards(boards = []) {
  const normalized = [];
  const seen = new Set();
  const pushBoard = (entry) => {
    const fqbn = String(entry?.fqbn || "").trim();
    if (!fqbn || seen.has(fqbn)) return;
    seen.add(fqbn);
    normalized.push({
      name: String(entry?.name || fqbn).trim() || fqbn,
      fqbn,
    });
  };

  for (const board of boards || []) {
    pushBoard(board);
  }
  for (const nanoOption of NANO_UPLOAD_VARIANTS) {
    pushBoard({ name: nanoOption.label, fqbn: nanoOption.fqbn });
  }
  return normalized;
}

export function getBoardAddressLimits(boardTarget = DEFAULT_BOARD_TARGET) {
  const profile = getBoardProfile(boardTarget);
  return {
    X: profile.layout.inputMax - 1,
    Y: profile.layout.outputMax - 1,
    A: profile.layout.analogMax - 1,
  };
}
