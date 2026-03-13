import type { AssignmentEngineInput, AssignmentEngineResult } from "./engine";
import { runAssignmentEngine } from "./engine";

/**
 * Rebalances assignments after cancellation/no-show.
 * Strategy: rerun engine with currently eligible operators.
 */
export function autoRebalance(input: AssignmentEngineInput): AssignmentEngineResult {
  return runAssignmentEngine(input);
}

