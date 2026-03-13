import type { OperatorShiftState } from "@/types/domain";

export type TransitionEvent =
  | "SEND_AVAILABILITY"
  | "AVAILABILITY_YES"
  | "AVAILABILITY_NO"
  | "AVAILABILITY_UNKNOWN"
  | "SEND_FINAL_CONFIRM"
  | "FINAL_YES"
  | "FINAL_NO"
  | "ASSIGN"
  | "MOVE_TO_STANDBY"
  | "CANCEL_AFTER_ASSIGNMENT"
  | "CANCEL_SHIFT"
  | "MARK_ARRIVED"
  | "MARK_LATE"
  | "MARK_NO_SHOW"
  | "RESET_TO_PENDING";

const TRANSITIONS: Record<OperatorShiftState, Partial<Record<TransitionEvent, OperatorShiftState>>> = {
  NOT_INVITED: {
    SEND_AVAILABILITY: "AVAILABILITY_PENDING"
  },
  AVAILABILITY_PENDING: {
    AVAILABILITY_YES: "AVAILABILITY_YES",
    AVAILABILITY_NO: "AVAILABILITY_NO",
    AVAILABILITY_UNKNOWN: "AVAILABILITY_UNKNOWN",
    CANCEL_SHIFT: "CANCELED_AFTER_ASSIGNMENT"
  },
  AVAILABILITY_YES: {
    SEND_FINAL_CONFIRM: "FINAL_CONFIRM_PENDING",
    ASSIGN: "ASSIGNED",
    MOVE_TO_STANDBY: "STANDBY",
    CANCEL_SHIFT: "CANCELED_AFTER_ASSIGNMENT"
  },
  AVAILABILITY_NO: {
    RESET_TO_PENDING: "AVAILABILITY_PENDING"
  },
  AVAILABILITY_UNKNOWN: {
    AVAILABILITY_YES: "AVAILABILITY_YES",
    AVAILABILITY_NO: "AVAILABILITY_NO",
    CANCEL_SHIFT: "CANCELED_AFTER_ASSIGNMENT"
  },
  FINAL_CONFIRM_PENDING: {
    FINAL_YES: "FINAL_YES",
    FINAL_NO: "FINAL_NO",
    AVAILABILITY_UNKNOWN: "AVAILABILITY_UNKNOWN",
    CANCEL_SHIFT: "CANCELED_AFTER_ASSIGNMENT"
  },
  FINAL_YES: {
    ASSIGN: "ASSIGNED",
    MOVE_TO_STANDBY: "STANDBY",
    CANCEL_SHIFT: "CANCELED_AFTER_ASSIGNMENT"
  },
  FINAL_NO: {
    MOVE_TO_STANDBY: "STANDBY"
  },
  ASSIGNED: {
    CANCEL_AFTER_ASSIGNMENT: "CANCELED_AFTER_ASSIGNMENT",
    MARK_ARRIVED: "ARRIVED",
    MARK_LATE: "LATE",
    MARK_NO_SHOW: "NO_SHOW",
    MOVE_TO_STANDBY: "STANDBY"
  },
  STANDBY: {
    ASSIGN: "ASSIGNED",
    MARK_ARRIVED: "ARRIVED",
    MARK_LATE: "LATE",
    MARK_NO_SHOW: "NO_SHOW"
  },
  CANCELED_AFTER_ASSIGNMENT: {
    ASSIGN: "ASSIGNED",
    MOVE_TO_STANDBY: "STANDBY"
  },
  ARRIVED: {},
  LATE: {
    MARK_ARRIVED: "ARRIVED"
  },
  NO_SHOW: {
    ASSIGN: "ASSIGNED",
    MOVE_TO_STANDBY: "STANDBY"
  }
};

export interface TransitionResult {
  ok: boolean;
  nextState: OperatorShiftState;
  reason: string | null;
}

export function transitionOperatorShift(
  currentState: OperatorShiftState,
  event: TransitionEvent
): TransitionResult {
  const next = TRANSITIONS[currentState]?.[event];
  if (!next) {
    return {
      ok: false,
      nextState: currentState,
      reason: `Illegal transition: ${currentState} --${event}--> ?`
    };
  }
  return {
    ok: true,
    nextState: next,
    reason: null
  };
}

