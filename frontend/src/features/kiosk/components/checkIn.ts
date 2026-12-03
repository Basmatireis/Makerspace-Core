import {
  requestTerminalEmailCode,
  terminalEmailCodeCheckIn,
  terminalEmailCodeCheckOut,
  terminalPasswordCheckIn,
  terminalPasswordCheckOut,
  terminalPinCheckIn,
  terminalPinCheckOut,
} from '../../../api/generated/attendance/attendance';
import type { TerminalRegistrationStarted, Visit } from '../../../api/generated/models';
import { ApiError, apiErrorCode } from '../../../api/http-client';

export type KioskAuthMethod = 'email_code' | 'pin' | 'password';

/**
 * What the person typed. It lives only in component state and is dropped when the flow ends or goes idle. For
 * `email_code` the identifier is the email address and the secret the emailed code, which stays valid until a
 * check-in succeeds, so the Lab Rules retry resubmits the same entries.
 */
export type Credentials = { method: KioskAuthMethod; identifier: string; secret: string };

/** How the person handles the Lab Rules in this check-in: confirm the given revision, or defer ("Later"). */
export type LabRulesChoice = { confirmVersionId: string } | { defer: true };

/**
 * A check-in with an emailed code that belongs to nobody yet answers 202 instead of 201: the code opened a registration
 * context (cookies are set). The generated client does not expose the status, so the body tells them apart.
 */
export function isRegistrationStarted(
  result: Visit | TerminalRegistrationStarted,
): result is TerminalRegistrationStarted {
  return !('id' in result) && 'expiresAt' in result;
}

export function checkIn(
  credentials: Credentials,
  labRules?: LabRulesChoice,
): Promise<Visit | TerminalRegistrationStarted> {
  const extra = !labRules
    ? {}
    : 'defer' in labRules
      ? { deferLabRules: true }
      : { confirmLabRulesVersionId: labRules.confirmVersionId };
  if (credentials.method === 'email_code') {
    return terminalEmailCodeCheckIn({ email: credentials.identifier, code: credentials.secret, ...extra });
  }
  return credentials.method === 'password'
    ? terminalPasswordCheckIn({ email: credentials.identifier, password: credentials.secret, ...extra })
    : terminalPinCheckIn({ loginName: credentials.identifier, pin: credentials.secret, ...extra });
}

export function checkOut(credentials: Credentials): Promise<Visit> {
  if (credentials.method === 'email_code') {
    return terminalEmailCodeCheckOut({ email: credentials.identifier, code: credentials.secret });
  }
  return credentials.method === 'password'
    ? terminalPasswordCheckOut({ email: credentials.identifier, password: credentials.secret })
    : terminalPinCheckOut({ loginName: credentials.identifier, pin: credentials.secret });
}

/** `blocking`: the person must confirm to be checked in; `warning`: they may also choose "Later". */
export type LabRulesNeed = 'blocking' | 'warning';

/** The Lab Rules need announced by a refused check-in (409), or null for every other failure. */
export function labRulesNeed(error: unknown): LabRulesNeed | null {
  switch (apiErrorCode(error)) {
    case 'lab_rules_confirmation_required':
      return 'blocking';
    case 'lab_rules_confirmation_suggested':
      return 'warning';
    default:
      return null;
  }
}

/** Why a code request was refused, for the message under the email field or above the form. */
export type EmailCodeProblem =
  'invalid' | 'domain' | 'mail_unavailable' | 'mail_unreachable' | 'rate_limited' | 'other';

/** Mails a check-in or check-out code; the answer is the same for every reachable address. */
export function requestEmailCode(email: string, purpose: 'check_in' | 'check_out'): Promise<void> {
  return requestTerminalEmailCode({ email, purpose });
}

export function emailCodeProblem(error: unknown): EmailCodeProblem {
  switch (apiErrorCode(error)) {
    case 'email_invalid':
      return 'invalid';
    case 'email_domain_unreachable':
      return 'domain';
    case 'mail_unavailable':
      return 'mail_unavailable';
    case 'mail_server_unreachable':
      return 'mail_unreachable';
    default:
      return error instanceof ApiError && error.status === 429 ? 'rate_limited' : 'other';
  }
}
