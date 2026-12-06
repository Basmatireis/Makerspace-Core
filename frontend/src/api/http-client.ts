import { refusedFieldOf, refusedFieldText } from './refusedField';

const CSRF_COOKIE_NAMES = ['__Host-makerspace_csrf', 'makerspace_csrf'] as const;
const CSRF_HEADER_NAME = 'X-CSRF-Token';
const ENROLLMENT_CSRF_COOKIE_NAMES = ['__Host-makerspace_enrollment_csrf', 'makerspace_enrollment_csrf'] as const;
const ENROLLMENT_CSRF_HEADER_NAME = 'X-Enrollment-CSRF-Token';

type ErrorEnvelope = {
  code?: string;
  message?: string;
  details?: unknown;
  requestId?: string;
};

export class ApiError<T = ErrorEnvelope> extends Error {
  readonly status: number;
  readonly data?: T;
  readonly requestId?: string;

  constructor(status: number, data?: T, fallbackMessage?: string) {
    const envelope = data as ErrorEnvelope | undefined;
    // A refused field is named, so every page that shows the message tells which field to fix.
    const field = refusedFieldOf(envelope);
    super(field ? refusedFieldText(field) : (envelope?.message ?? fallbackMessage ?? `Request failed (${status})`));
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.requestId = envelope?.requestId;
  }
}

/** The machine-readable `code` of an API error envelope, or undefined for other failures. */
export function apiErrorCode(error: unknown): string | undefined {
  return error instanceof ApiError ? (error.data as ErrorEnvelope | undefined)?.code : undefined;
}

export type ErrorType<T> = ApiError<T>;
export type BodyType<T> = T;

function readCookie(name: string): string | undefined {
  const prefix = `${encodeURIComponent(name)}=`;
  const part = document.cookie
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix));

  return part ? decodeURIComponent(part.slice(prefix.length)) : undefined;
}

function hasBody(response: Response): boolean {
  return ![204, 205, 304].includes(response.status);
}

async function readResponse(response: Response): Promise<unknown> {
  if (!hasBody(response)) {
    return undefined;
  }

  const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (contentType === 'application/json' || contentType.endsWith('+json')) {
    return response.json();
  }
  if (
    contentType.startsWith('image/') ||
    contentType === 'application/pdf' ||
    contentType === 'application/octet-stream' ||
    response.headers.has('content-disposition')
  ) {
    return response.blob();
  }

  return response.text();
}

export type ApiTransport = (url: string, init: RequestInit) => Promise<Response>;
let apiTransport: ApiTransport | null = null;

/** Routes every API request through `transport` instead of the network (demo mode); null restores `fetch`. */
export function setApiTransport(transport: ApiTransport | null): void {
  apiTransport = transport;
}

export type ReauthenticationRequest = { requiredAssurance?: string; withinMinutes?: number };
type ReauthenticationHandler = (request: ReauthenticationRequest) => Promise<boolean>;

let reauthenticationHandler: ReauthenticationHandler | null = null;
let reauthenticationInProgress: Promise<boolean> | null = null;

/**
 * Registers the prompt that runs when an operation needs a fresh sign-in (`403 reauthentication_required`). It
 * resolves true after a successful reauthentication, and the original request is then repeated once.
 */
export function setReauthenticationHandler(handler: ReauthenticationHandler | null): void {
  reauthenticationHandler = handler;
}

function reauthenticationRequest(error: unknown): ReauthenticationRequest | null {
  if (!(error instanceof ApiError) || error.status !== 403) return null;
  const envelope = error.data as ErrorEnvelope | undefined;
  if (envelope?.code !== 'reauthentication_required') return null;
  const details = (envelope.details ?? {}) as ReauthenticationRequest;
  return { requiredAssurance: details.requiredAssurance, withinMinutes: details.withinMinutes };
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(url, options);
  } catch (error) {
    const request = reauthenticationRequest(error);
    const handler = reauthenticationHandler;
    // The reauthentication endpoints themselves never trigger a prompt, and a request is repeated at most once.
    if (!request || !handler || new URL(url, window.location.origin).pathname.includes('/auth/reauthenticate')) {
      throw error;
    }
    // Concurrent requests that fail together share one prompt.
    reauthenticationInProgress ??= handler(request).finally(() => {
      reauthenticationInProgress = null;
    });
    if (!(await reauthenticationInProgress)) throw error;
    return send<T>(url, options);
  }
}

async function send<T>(url: string, options: RequestInit): Promise<T> {
  const headers = new Headers(options.headers);
  const method = (options.method ?? 'GET').toUpperCase();
  const csrfToken = CSRF_COOKIE_NAMES.map(readCookie).find(Boolean);
  const enrollmentCSRFToken = ENROLLMENT_CSRF_COOKIE_NAMES.map(readCookie).find(Boolean);

  headers.set('Accept', 'application/json');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    headers.set(CSRF_HEADER_NAME, csrfToken);
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && url.includes('/visitor-enrollment/') && enrollmentCSRFToken) {
    headers.set(ENROLLMENT_CSRF_HEADER_NAME, enrollmentCSRFToken);
  }

  const response = await (apiTransport ?? fetch)(url, {
    ...options,
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
  });
  const data = await readResponse(response);

  if (!response.ok) {
    const pathname = new URL(url, window.location.origin).pathname;
    const isPublicAuthenticationRequest =
      pathname.endsWith('/auth/login') ||
      pathname.includes('/auth/login/') ||
      pathname.startsWith('/api/v1/auth/passkey/') ||
      pathname.includes('/auth/reauthenticate') ||
      pathname.endsWith('/auth/pin/login') ||
      pathname.endsWith('/auth/password-reset/complete') ||
      pathname.includes('/visitor-enrollment/');
    const isPublicBrandingRequest =
      pathname.includes('/public/config') ||
      pathname.includes('/public/legal/') ||
      pathname.includes('/public/branding/assets/');
    const isPublicEventRequest = pathname.includes('/public/events/') || pathname.includes('/public/event-signups/');
    const isPublicKioskRequest = pathname.includes('/terminal/') || pathname.includes('/public/surveys/');
    const isCurrentUserProbe = method === 'GET' && pathname.endsWith('/auth/me');
    if (
      response.status === 401 &&
      !isPublicAuthenticationRequest &&
      !isPublicBrandingRequest &&
      !isPublicEventRequest &&
      !isPublicKioskRequest &&
      !isCurrentUserProbe
    ) {
      window.dispatchEvent(new CustomEvent('makerspace:session-expired', { detail: data }));
    }
    if (response.status === 403 && (data as ErrorEnvelope | undefined)?.code === 'mfa_setup_required') {
      window.dispatchEvent(new CustomEvent('makerspace:mfa-setup-required'));
    }
    throw new ApiError(response.status, data, response.statusText);
  }

  return data as T;
}
