export const PASSCODE_LENGTH = 4;
export const PASSCODE_MAX_FAILURES = 5;
export const PASSCODE_LOCK_MINUTES = 15;
export const UNLOCK_MINUTES = 15;

/** Areas that need the personal passcode on top of the permission. */
export const SENSITIVE_AREAS = {
  billing: { label: "Billing", permission: "billing:manage" },
  team: { label: "Team", permission: "team:manage" },
  settings: { label: "Settings", permission: "settings:manage" },
} as const;

export type SensitiveArea = keyof typeof SENSITIVE_AREAS;

export function isValidPasscode(code: string): boolean {
  return new RegExp(`^\\d{${PASSCODE_LENGTH}}$`).test(code);
}

export interface PasscodeAttemptState {
  passcodeFailures?: number;
  passcodeLockedUntil?: string;
}

export function lockedUntil(state: PasscodeAttemptState, now: Date): Date | null {
  if (!state.passcodeLockedUntil) return null;
  const until = new Date(state.passcodeLockedUntil);
  return until > now ? until : null;
}

/**
 * Applies one passcode attempt. Five wrong tries in a row lock the passcode for
 * 15 minutes, which is what makes a 4-digit code acceptable.
 */
export function applyAttempt(state: PasscodeAttemptState, correct: boolean, now: Date): { outcome: "unlocked" | "wrong" | "locked"; next: PasscodeAttemptState; attemptsLeft: number } {
  if (lockedUntil(state, now)) return { outcome: "locked", next: state, attemptsLeft: 0 };
  if (correct) return { outcome: "unlocked", next: { passcodeFailures: 0, passcodeLockedUntil: undefined }, attemptsLeft: PASSCODE_MAX_FAILURES };
  const failures = (state.passcodeFailures ?? 0) + 1;
  if (failures >= PASSCODE_MAX_FAILURES) {
    return { outcome: "locked", next: { passcodeFailures: 0, passcodeLockedUntil: new Date(now.getTime() + PASSCODE_LOCK_MINUTES * 60_000).toISOString() }, attemptsLeft: 0 };
  }
  return { outcome: "wrong", next: { passcodeFailures: failures, passcodeLockedUntil: undefined }, attemptsLeft: PASSCODE_MAX_FAILURES - failures };
}
