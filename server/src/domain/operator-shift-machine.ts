/**
 * Server-side operator-shift state machine.
 * Mirrors the client-side machine in src/domain/state-machine/operator-shift-machine.ts.
 * 
 * If you change this file, update the client machine too — they must stay in sync.
 */

export type OperatorShiftState =
  | 'NOT_INVITED'
  | 'AVAILABILITY_PENDING'
  | 'AVAILABILITY_YES'
  | 'AVAILABILITY_NO'
  | 'AVAILABILITY_UNKNOWN'
  | 'FINAL_CONFIRM_PENDING'
  | 'FINAL_YES'
  | 'FINAL_NO'
  | 'ASSIGNED'
  | 'STANDBY'
  | 'CANCELED_AFTER_ASSIGNMENT'
  | 'ARRIVED'
  | 'LATE'
  | 'NO_SHOW';

export type TransitionEvent =
  | 'SEND_AVAILABILITY'
  | 'AVAILABILITY_YES'
  | 'AVAILABILITY_NO'
  | 'AVAILABILITY_UNKNOWN'
  | 'SEND_FINAL_CONFIRM'
  | 'FINAL_YES'
  | 'FINAL_NO'
  | 'ASSIGN'
  | 'MOVE_TO_STANDBY'
  | 'CANCEL_AFTER_ASSIGNMENT'
  | 'CANCEL_SHIFT'
  | 'MARK_ARRIVED'
  | 'MARK_LATE'
  | 'MARK_NO_SHOW'
  | 'RESET_TO_PENDING';

const TRANSITIONS: Record<OperatorShiftState, Partial<Record<TransitionEvent, OperatorShiftState>>> = {
  NOT_INVITED: {
    SEND_AVAILABILITY: 'AVAILABILITY_PENDING'
  },
  AVAILABILITY_PENDING: {
    AVAILABILITY_YES: 'AVAILABILITY_YES',
    AVAILABILITY_NO: 'AVAILABILITY_NO',
    AVAILABILITY_UNKNOWN: 'AVAILABILITY_UNKNOWN',
    CANCEL_SHIFT: 'CANCELED_AFTER_ASSIGNMENT'
  },
  AVAILABILITY_YES: {
    SEND_FINAL_CONFIRM: 'FINAL_CONFIRM_PENDING',
    ASSIGN: 'ASSIGNED',
    MOVE_TO_STANDBY: 'STANDBY',
    CANCEL_SHIFT: 'CANCELED_AFTER_ASSIGNMENT'
  },
  AVAILABILITY_NO: {
    RESET_TO_PENDING: 'AVAILABILITY_PENDING'
  },
  AVAILABILITY_UNKNOWN: {
    AVAILABILITY_YES: 'AVAILABILITY_YES',
    AVAILABILITY_NO: 'AVAILABILITY_NO',
    CANCEL_SHIFT: 'CANCELED_AFTER_ASSIGNMENT'
  },
  FINAL_CONFIRM_PENDING: {
    FINAL_YES: 'FINAL_YES',
    FINAL_NO: 'FINAL_NO',
    AVAILABILITY_UNKNOWN: 'AVAILABILITY_UNKNOWN',
    CANCEL_SHIFT: 'CANCELED_AFTER_ASSIGNMENT'
  },
  FINAL_YES: {
    ASSIGN: 'ASSIGNED',
    MOVE_TO_STANDBY: 'STANDBY',
    CANCEL_SHIFT: 'CANCELED_AFTER_ASSIGNMENT'
  },
  FINAL_NO: {
    MOVE_TO_STANDBY: 'STANDBY'
  },
  ASSIGNED: {
    CANCEL_AFTER_ASSIGNMENT: 'CANCELED_AFTER_ASSIGNMENT',
    MARK_ARRIVED: 'ARRIVED',
    MARK_LATE: 'LATE',
    MARK_NO_SHOW: 'NO_SHOW',
    MOVE_TO_STANDBY: 'STANDBY'
  },
  STANDBY: {
    ASSIGN: 'ASSIGNED',
    MARK_ARRIVED: 'ARRIVED',
    MARK_LATE: 'LATE',
    MARK_NO_SHOW: 'NO_SHOW'
  },
  CANCELED_AFTER_ASSIGNMENT: {
    ASSIGN: 'ASSIGNED',
    MOVE_TO_STANDBY: 'STANDBY'
  },
  ARRIVED: {},
  LATE: {
    MARK_ARRIVED: 'ARRIVED'
  },
  NO_SHOW: {
    ASSIGN: 'ASSIGNED',
    MOVE_TO_STANDBY: 'STANDBY'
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

/**
 * Map a target state to the event required to reach it.
 * Auto-assignment uses target states (ASSIGNED, STANDBY), so we need to infer the event.
 */
export function eventForTargetState(targetState: OperatorShiftState): TransitionEvent | null {
  switch (targetState) {
    case 'ASSIGNED': return 'ASSIGN';
    case 'STANDBY': return 'MOVE_TO_STANDBY';
    case 'AVAILABILITY_YES': return 'AVAILABILITY_YES';
    case 'AVAILABILITY_NO': return 'AVAILABILITY_NO';
    case 'AVAILABILITY_UNKNOWN': return 'AVAILABILITY_UNKNOWN';
    case 'AVAILABILITY_PENDING': return 'SEND_AVAILABILITY';
    case 'FINAL_CONFIRM_PENDING': return 'SEND_FINAL_CONFIRM';
    case 'FINAL_YES': return 'FINAL_YES';
    case 'FINAL_NO': return 'FINAL_NO';
    case 'CANCELED_AFTER_ASSIGNMENT': return 'CANCEL_AFTER_ASSIGNMENT';
    case 'ARRIVED': return 'MARK_ARRIVED';
    case 'LATE': return 'MARK_LATE';
    case 'NO_SHOW': return 'MARK_NO_SHOW';
    default: return null;
  }
}

/**
 * Validate and execute a state transition, returning the new state.
 * Used where direct state writes happen on the server.
 */
export function validateAndTransition(
  currentState: OperatorShiftState,
  targetState: OperatorShiftState
): TransitionResult {
  // Same state = no-op success
  if (currentState === targetState) {
    return { ok: true, nextState: targetState, reason: null };
  }
  
  const event = eventForTargetState(targetState);
  if (!event) {
    return {
      ok: false,
      nextState: currentState,
      reason: `No event mapped for target state: ${targetState}`
    };
  }
  
  return transitionOperatorShift(currentState, event);
}
