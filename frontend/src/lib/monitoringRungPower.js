import { buildRungExecutionModel, evaluateRungPower } from "@/lib/rungExecutionModel";

export function computeMonitoringRungPower(rungs, simState) {
  const nextPower = {};
  for (const rung of rungs || []) {
    if (!rung?.id) continue;
    const model = buildRungExecutionModel(rung);
    const evaluated = evaluateRungPower(model, simState || {});
    nextPower[rung.id] = !!evaluated.rungPowered;
  }
  return nextPower;
}

