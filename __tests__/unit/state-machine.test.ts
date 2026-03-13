import { transitionOperatorShift, TransitionEvent } from "@/domain/state-machine/operator-shift-machine";
import type { OperatorShiftState } from "@/types/domain";

/**
 * Comprehensive tests for the operator-shift state machine.
 * Covers the full lifecycle, every valid transition, terminal states,
 * recovery paths, and illegal transitions.
 */

// All states in the machine
const ALL_STATES: OperatorShiftState[] = [
  "NOT_INVITED",
  "AVAILABILITY_PENDING",
  "AVAILABILITY_YES",
  "AVAILABILITY_NO",
  "AVAILABILITY_UNKNOWN",
  "FINAL_CONFIRM_PENDING",
  "FINAL_YES",
  "FINAL_NO",
  "ASSIGNED",
  "STANDBY",
  "CANCELED_AFTER_ASSIGNMENT",
  "ARRIVED",
  "LATE",
  "NO_SHOW",
];

// All events
const ALL_EVENTS: TransitionEvent[] = [
  "SEND_AVAILABILITY",
  "AVAILABILITY_YES",
  "AVAILABILITY_NO",
  "AVAILABILITY_UNKNOWN",
  "SEND_FINAL_CONFIRM",
  "FINAL_YES",
  "FINAL_NO",
  "ASSIGN",
  "MOVE_TO_STANDBY",
  "CANCEL_AFTER_ASSIGNMENT",
  "CANCEL_SHIFT",
  "MARK_ARRIVED",
  "MARK_LATE",
  "MARK_NO_SHOW",
  "RESET_TO_PENDING",
];

// Expected valid transitions: [fromState, event, expectedNextState]
const VALID_TRANSITIONS: [OperatorShiftState, TransitionEvent, OperatorShiftState][] = [
  // NOT_INVITED
  ["NOT_INVITED", "SEND_AVAILABILITY", "AVAILABILITY_PENDING"],
  // AVAILABILITY_PENDING
  ["AVAILABILITY_PENDING", "AVAILABILITY_YES", "AVAILABILITY_YES"],
  ["AVAILABILITY_PENDING", "AVAILABILITY_NO", "AVAILABILITY_NO"],
  ["AVAILABILITY_PENDING", "AVAILABILITY_UNKNOWN", "AVAILABILITY_UNKNOWN"],
  ["AVAILABILITY_PENDING", "CANCEL_SHIFT", "CANCELED_AFTER_ASSIGNMENT"],
  // AVAILABILITY_YES
  ["AVAILABILITY_YES", "SEND_FINAL_CONFIRM", "FINAL_CONFIRM_PENDING"],
  ["AVAILABILITY_YES", "ASSIGN", "ASSIGNED"],
  ["AVAILABILITY_YES", "MOVE_TO_STANDBY", "STANDBY"],
  ["AVAILABILITY_YES", "CANCEL_SHIFT", "CANCELED_AFTER_ASSIGNMENT"],
  // AVAILABILITY_NO
  ["AVAILABILITY_NO", "RESET_TO_PENDING", "AVAILABILITY_PENDING"],
  // AVAILABILITY_UNKNOWN
  ["AVAILABILITY_UNKNOWN", "AVAILABILITY_YES", "AVAILABILITY_YES"],
  ["AVAILABILITY_UNKNOWN", "AVAILABILITY_NO", "AVAILABILITY_NO"],
  ["AVAILABILITY_UNKNOWN", "CANCEL_SHIFT", "CANCELED_AFTER_ASSIGNMENT"],
  // FINAL_CONFIRM_PENDING
  ["FINAL_CONFIRM_PENDING", "FINAL_YES", "FINAL_YES"],
  ["FINAL_CONFIRM_PENDING", "FINAL_NO", "FINAL_NO"],
  ["FINAL_CONFIRM_PENDING", "AVAILABILITY_UNKNOWN", "AVAILABILITY_UNKNOWN"],
  ["FINAL_CONFIRM_PENDING", "CANCEL_SHIFT", "CANCELED_AFTER_ASSIGNMENT"],
  // FINAL_YES
  ["FINAL_YES", "ASSIGN", "ASSIGNED"],
  ["FINAL_YES", "MOVE_TO_STANDBY", "STANDBY"],
  ["FINAL_YES", "CANCEL_SHIFT", "CANCELED_AFTER_ASSIGNMENT"],
  // FINAL_NO
  ["FINAL_NO", "MOVE_TO_STANDBY", "STANDBY"],
  // ASSIGNED
  ["ASSIGNED", "CANCEL_AFTER_ASSIGNMENT", "CANCELED_AFTER_ASSIGNMENT"],
  ["ASSIGNED", "MARK_ARRIVED", "ARRIVED"],
  ["ASSIGNED", "MARK_LATE", "LATE"],
  ["ASSIGNED", "MARK_NO_SHOW", "NO_SHOW"],
  ["ASSIGNED", "MOVE_TO_STANDBY", "STANDBY"],
  // STANDBY
  ["STANDBY", "ASSIGN", "ASSIGNED"],
  ["STANDBY", "MARK_ARRIVED", "ARRIVED"],
  ["STANDBY", "MARK_LATE", "LATE"],
  ["STANDBY", "MARK_NO_SHOW", "NO_SHOW"],
  // CANCELED_AFTER_ASSIGNMENT
  ["CANCELED_AFTER_ASSIGNMENT", "ASSIGN", "ASSIGNED"],
  ["CANCELED_AFTER_ASSIGNMENT", "MOVE_TO_STANDBY", "STANDBY"],
  // LATE
  ["LATE", "MARK_ARRIVED", "ARRIVED"],
  // NO_SHOW
  ["NO_SHOW", "ASSIGN", "ASSIGNED"],
  ["NO_SHOW", "MOVE_TO_STANDBY", "STANDBY"],
];

describe("operator shift state machine", () => {
  // ── Valid transitions ──────────────────────────────────────────────

  describe("valid transitions", () => {
    test.each(VALID_TRANSITIONS)(
      "%s + %s → %s",
      (from, event, expected) => {
        const res = transitionOperatorShift(from, event);
        expect(res.ok).toBe(true);
        expect(res.nextState).toBe(expected);
        expect(res.reason).toBeNull();
      }
    );
  });

  // ── Full lifecycle (happy path) ────────────────────────────────────

  describe("full happy-path lifecycle", () => {
    test("NOT_INVITED → AVAILABILITY_PENDING → AVAILABILITY_YES → FINAL_CONFIRM_PENDING → FINAL_YES → ASSIGNED → ARRIVED", () => {
      const steps: [TransitionEvent, OperatorShiftState][] = [
        ["SEND_AVAILABILITY", "AVAILABILITY_PENDING"],
        ["AVAILABILITY_YES", "AVAILABILITY_YES"],
        ["SEND_FINAL_CONFIRM", "FINAL_CONFIRM_PENDING"],
        ["FINAL_YES", "FINAL_YES"],
        ["ASSIGN", "ASSIGNED"],
        ["MARK_ARRIVED", "ARRIVED"],
      ];

      let current: OperatorShiftState = "NOT_INVITED";
      for (const [event, expectedNext] of steps) {
        const res = transitionOperatorShift(current, event);
        expect(res.ok).toBe(true);
        expect(res.nextState).toBe(expectedNext);
        current = res.nextState;
      }
    });

    test("direct assignment path (skip final confirm): AVAILABILITY_YES → ASSIGNED → ARRIVED", () => {
      let current: OperatorShiftState = "AVAILABILITY_YES";

      let res = transitionOperatorShift(current, "ASSIGN");
      expect(res.ok).toBe(true);
      current = res.nextState;
      expect(current).toBe("ASSIGNED");

      res = transitionOperatorShift(current, "MARK_ARRIVED");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("ARRIVED");
    });

    test("standby path: FINAL_YES → STANDBY → ASSIGNED → ARRIVED", () => {
      let current: OperatorShiftState = "FINAL_YES";

      let res = transitionOperatorShift(current, "MOVE_TO_STANDBY");
      expect(res.ok).toBe(true);
      current = res.nextState;
      expect(current).toBe("STANDBY");

      res = transitionOperatorShift(current, "ASSIGN");
      expect(res.ok).toBe(true);
      current = res.nextState;
      expect(current).toBe("ASSIGNED");

      res = transitionOperatorShift(current, "MARK_ARRIVED");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("ARRIVED");
    });
  });

  // ── Terminal states ────────────────────────────────────────────────

  describe("terminal states", () => {
    test("ARRIVED is terminal — no transitions out", () => {
      for (const event of ALL_EVENTS) {
        const res = transitionOperatorShift("ARRIVED", event);
        expect(res.ok).toBe(false);
        expect(res.nextState).toBe("ARRIVED");
      }
    });
  });

  // ── Recovery paths ─────────────────────────────────────────────────

  describe("recovery paths", () => {
    test("NO_SHOW can recover to ASSIGNED", () => {
      const res = transitionOperatorShift("NO_SHOW", "ASSIGN");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("ASSIGNED");
    });

    test("NO_SHOW can recover to STANDBY", () => {
      const res = transitionOperatorShift("NO_SHOW", "MOVE_TO_STANDBY");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("STANDBY");
    });

    test("CANCELED_AFTER_ASSIGNMENT can recover to ASSIGNED", () => {
      const res = transitionOperatorShift("CANCELED_AFTER_ASSIGNMENT", "ASSIGN");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("ASSIGNED");
    });

    test("CANCELED_AFTER_ASSIGNMENT can recover to STANDBY", () => {
      const res = transitionOperatorShift("CANCELED_AFTER_ASSIGNMENT", "MOVE_TO_STANDBY");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("STANDBY");
    });

    test("LATE can transition to ARRIVED", () => {
      const res = transitionOperatorShift("LATE", "MARK_ARRIVED");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("ARRIVED");
    });

    test("AVAILABILITY_NO can reset to AVAILABILITY_PENDING", () => {
      const res = transitionOperatorShift("AVAILABILITY_NO", "RESET_TO_PENDING");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("AVAILABILITY_PENDING");
    });

    test("FINAL_CONFIRM_PENDING can fall back to AVAILABILITY_UNKNOWN", () => {
      const res = transitionOperatorShift("FINAL_CONFIRM_PENDING", "AVAILABILITY_UNKNOWN");
      expect(res.ok).toBe(true);
      expect(res.nextState).toBe("AVAILABILITY_UNKNOWN");
    });
  });

  // ── Illegal transitions ────────────────────────────────────────────

  describe("illegal transitions", () => {
    test("cannot go backwards ASSIGNED → FINAL_YES", () => {
      const res = transitionOperatorShift("ASSIGNED", "FINAL_YES");
      expect(res.ok).toBe(false);
      expect(res.nextState).toBe("ASSIGNED");
      expect(res.reason).toContain("Illegal transition");
    });

    test("cannot skip from NOT_INVITED to ASSIGNED", () => {
      const res = transitionOperatorShift("NOT_INVITED", "ASSIGN");
      expect(res.ok).toBe(false);
    });

    test("AVAILABILITY_NO cannot go directly to AVAILABILITY_YES", () => {
      const res = transitionOperatorShift("AVAILABILITY_NO", "AVAILABILITY_YES");
      expect(res.ok).toBe(false);
    });

    test("FINAL_NO cannot assign directly", () => {
      const res = transitionOperatorShift("FINAL_NO", "ASSIGN");
      expect(res.ok).toBe(false);
    });

    test("STANDBY cannot cancel after assignment via CANCEL_AFTER_ASSIGNMENT", () => {
      const res = transitionOperatorShift("STANDBY", "CANCEL_AFTER_ASSIGNMENT");
      expect(res.ok).toBe(false);
    });

    test("LATE cannot be marked as NO_SHOW", () => {
      const res = transitionOperatorShift("LATE", "MARK_NO_SHOW");
      expect(res.ok).toBe(false);
    });
  });

  // ── Exhaustive invalid-event coverage for selected states ──────────

  describe("exhaustive invalid events for key states", () => {
    // For NOT_INVITED, only SEND_AVAILABILITY is valid
    const notInvitedInvalid = ALL_EVENTS.filter(e => e !== "SEND_AVAILABILITY");
    test.each(notInvitedInvalid)(
      "NOT_INVITED + %s → invalid",
      (event) => {
        const res = transitionOperatorShift("NOT_INVITED", event);
        expect(res.ok).toBe(false);
        expect(res.nextState).toBe("NOT_INVITED");
      }
    );

    // For ARRIVED, ALL events are invalid (terminal)
    test.each(ALL_EVENTS)(
      "ARRIVED + %s → invalid",
      (event) => {
        const res = transitionOperatorShift("ARRIVED", event);
        expect(res.ok).toBe(false);
      }
    );
  });

  // ── Error message format ───────────────────────────────────────────

  describe("error message format", () => {
    test("reason includes state and event names", () => {
      const res = transitionOperatorShift("ARRIVED", "ASSIGN");
      expect(res.reason).toBe("Illegal transition: ARRIVED --ASSIGN--> ?");
    });
  });

  // ── Transition count sanity check ──────────────────────────────────

  describe("transition coverage", () => {
    test("total valid transitions count matches expected", () => {
      let validCount = 0;
      for (const state of ALL_STATES) {
        for (const event of ALL_EVENTS) {
          if (transitionOperatorShift(state, event).ok) validCount++;
        }
      }
      // 34 valid transitions in the table above
      expect(validCount).toBe(VALID_TRANSITIONS.length);
    });
  });
});
