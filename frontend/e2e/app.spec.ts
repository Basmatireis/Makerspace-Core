import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { defaultPublicBrandingConfiguration } from './branding-fixtures';
import { welcomeTourSeen } from './guide-progress';

type ApiState = {
  authenticated: boolean;
  expirePasswordChange?: boolean;
  openDayPeriods?: unknown[];
  person?: ReturnType<typeof managedPerson>;
  people?: ReturnType<typeof managedPerson>[];
  publicBranding?: ReturnType<typeof defaultPublicBrandingConfiguration>;
  makerspaceStatus?: ReturnType<typeof personMakerspaceStatus>;
  role?: ReturnType<typeof customRole>;
  extraRoles?: ReturnType<typeof customRole>[];
  personalDashboard?: ReturnType<typeof personalDashboard>;
  supervisorDashboard?: ReturnType<typeof supervisorDashboard>;
  staffingRules?: ReturnType<typeof staffingRules>;
  user?: ReturnType<typeof currentUser>;
  deviceTypes?: unknown[];
  sessionPolicies?: unknown[];
  pairedDevices?: unknown[];
};

const personId = '0192f6f8-743e-7c77-a349-cd07c3e8a901';
const accountId = '0192f6f8-743e-7c77-a349-cd07c3e8a902';
const roleId = '0192f6f8-743e-7c77-a349-cd07c3e8a903';
const pageErrors = new WeakMap<Page, Error[]>();
const passwordIdentityId = '0192f6f8-743e-7c77-a349-cd07c3e8a904';
const managedPersonId = '0192f6f8-743e-7c77-a349-cd07c3e8a905';
const roomAccessEntryId = '0192f6f8-743e-7c77-a349-cd07c3e8a951';
const traineePersonId = '0192f6f8-743e-7c77-a349-cd07c3e8a907';
const managedAccountId = '0192f6f8-743e-7c77-a349-cd07c3e8a906';
const openDayPeriodId = '0192f6f8-743e-7c77-a349-cd07c3e8a932';

async function visibleBoundingBox(locator: Locator, label: string) {
  await expect(locator).toBeVisible();
  let measured: Awaited<ReturnType<Locator['boundingBox']>>;
  await expect
    .poll(
      async () => {
        const bounds = await locator.boundingBox();
        if (bounds) measured = bounds;
        return bounds;
      },
      {
        message: `Could not measure the ${label}.`,
      },
    )
    .not.toBeNull();
  if (!measured) throw new Error(`Could not measure the ${label}.`);
  return measured;
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors: Error[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(error));
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page) ?? []).toEqual([]);
});

function currentUser(permissions: string[] = []) {
  return {
    person: {
      id: personId,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.test',
      phone: null,
      roles: [],
      account: {
        id: accountId,
        personId,
        loginEmail: 'ada.login@example.test',
        emailCodeEnabled: false,
        provisioningSource: 'local',
        firstAuthenticatedAt: '2026-01-01T00:00:00Z',
        authIdentities: [
          {
            id: passwordIdentityId,
            kind: 'password',
            displayIdentifier: 'ada.login@example.test',
            verifiedAt: '2026-01-01T00:00:00Z',
            disabledAt: null,
            usable: true,
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
        status: 'enabled',
        passwordStatus: 'active',
        version: 1,
      },
      memberSince: '2025-01-01',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
    },
    account: {
      id: accountId,
      personId,
      loginEmail: 'ada.login@example.test',
      emailCodeEnabled: false,
      provisioningSource: 'local',
      firstAuthenticatedAt: '2026-01-01T00:00:00Z',
      authIdentities: [
        {
          id: passwordIdentityId,
          kind: 'password',
          displayIdentifier: 'ada.login@example.test',
          verifiedAt: '2026-01-01T00:00:00Z',
          disabledAt: null,
          usable: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      status: 'enabled',
      passwordStatus: 'active',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
    },
    permissions,
    authenticationAssurance: 'normal',
    authentication: {
      method: 'password',
      assurance: 'normal',
      authenticatedAt: '2026-01-01T00:00:00Z',
      authenticatedAssurance: 'normal',
      mfaEnrolled: false,
      mfaRequired: false,
      mfaSetupRequired: false,
      secondFactorMethods: [],
      reauthenticationRequired: [],
    },
    managedDevice: null,
    session: {
      idleExpiresAt: '2099-01-01T01:00:00Z',
      absoluteExpiresAt: '2099-01-02T00:00:00Z',
      postSessionDestination: 'login',
    },
    delegablePermissionGrants: permissions.map((permissionId) => ({
      permissionId,
      scope: 'everywhere',
      deviceTypeIds: [],
      minimumAssurance: 'low',
    })),
    notificationConsentRequired: false,
    laborordnungStatus: {
      mode: 'not_required',
      state: 'not_required',
      actionRequired: false,
      currentVersion: null,
      latestConfirmedVersion: null,
      latestConfirmedAt: null,
    },
  };
}

function customRole() {
  return {
    id: roleId,
    name: 'Workshop supervisors',
    description: 'May manage routine workshop access.',
    systemKey: null,
    permissionGrants: ['people.read.all', 'roles.read', 'roles.manage'].map((permissionId) => ({
      permissionId,
      scope: 'everywhere',
      deviceTypeIds: [],
      minimumAssurance: 'low',
    })),
    profileImageRequired: false,
    laborordnungMode: 'not_required',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    version: 1,
  };
}

function managedPerson(role = customRole()) {
  return {
    id: managedPersonId,
    firstName: 'Grace',
    lastName: 'Hopper',
    email: 'grace@example.test',
    phone: null,
    matriculationNumber: 'M-0042',
    roles: [{ id: role.id, name: role.name, systemKey: role.systemKey }],
    account: {
      id: managedAccountId,
      personId: managedPersonId,
      loginEmail: 'grace.login@example.test',
      emailCodeEnabled: false,
      provisioningSource: 'local',
      firstAuthenticatedAt: '2026-01-01T00:00:00Z',
      authIdentities: [
        {
          id: passwordIdentityId,
          kind: 'password',
          displayIdentifier: 'grace.login@example.test',
          verifiedAt: '2026-01-01T00:00:00Z',
          disabledAt: null,
          usable: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      status: 'enabled',
      passwordStatus: 'active',
      version: 1,
    },
    memberSince: '2025-01-01',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    version: 1,
  };
}

function personMakerspaceStatus() {
  return {
    laborordnungStatus: {
      mode: 'warning',
      state: 'outdated',
      actionRequired: true,
      currentVersion: { humanRevision: '2026-09' },
      latestConfirmedVersion: { humanRevision: '2025-09' },
      latestConfirmedAt: null,
    },
    upcomingOpenDayAssignments: [
      {
        assignmentId: '0192f6f8-743e-7c77-a349-cd07c3e8a930',
        openDayId: '0192f6f8-743e-7c77-a349-cd07c3e8a931',
        periodId: '0192f6f8-743e-7c77-a349-cd07c3e8a932',
        periodName: 'Autumn Open Days',
        startsAt: '2026-10-10T08:00:00Z',
        endsAt: '2026-10-10T12:00:00Z',
        role: 'supervisor',
      },
    ],
  };
}

function staffingRules() {
  return {
    supervisorMinimum: 2,
    traineeMinimum: 2,
    traineeReadyAfter: 3,
    warningWindowDays: 14,
    countBy: 'timeslot',
    defaultDeadline: 'period_end',
    exceptions: [{ roleId, roleName: 'Workshop supervisors', minimum: 1 }],
    roomAccess: { trainees: true, openDays: true, labRules: true, profilePhoto: false },
    version: 4,
    updatedAt: '2026-09-01T10:00:00Z',
  };
}

function supervisorDashboard() {
  const row = {
    personVersion: 1,
    extraRoles: [] as string[],
    competencies: [{ id: '0192f6f8-743e-7c77-a349-cd07c3e8a950', label: '3D printing' }],
    minimumExceptionRole: null,
    excused: false,
    excusalReason: null,
    nextAssignment: null,
  };
  return {
    semester: {
      periodId: openDayPeriodId,
      name: 'Autumn Open Days',
      startsOn: '2026-09-01',
      endsOn: '2027-02-28',
      signUpBy: '2027-02-28',
    },
    rules: staffingRules(),
    supervisors: [
      {
        ...row,
        personId: managedPersonId,
        name: 'Grace Hopper',
        membership: 'supervisor',
        extraRoles: ['Workshop supervisors'],
        hasProfileImage: true,
        laborordnungState: 'current',
        workingGroups: ['Laser'],
        roomAccess: {
          hasAccess: false,
          since: '2026-08-01T10:00:00Z',
          earned: true,
          todo: 'give',
          conditions: [
            { id: 'membership', met: true },
            { id: 'open_days', met: true },
            { id: 'lab_rules', met: true },
          ],
          openDays: { semester: 'Autumn Open Days', signedUp: 3, minimum: 2, excused: false },
          missedSemester: null,
        },
        staffed: 2,
        booked: 1,
        staffedAsTrainee: 0,
        minimum: 2,
        minimumSource: 'membership',
        status: 'fulfilled',
        missing: 0,
        lastOpenDayAt: '2026-10-10T08:00:00Z',
        nextAssignment: {
          openDayId: '0192f6f8-743e-7c77-a349-cd07c3e8a931',
          startsAt: '2026-12-10T16:00:00Z',
          endsAt: '2026-12-10T19:00:00Z',
        },
        memberSince: '2025-01-01',
      },
      {
        ...row,
        personId: traineePersonId,
        name: 'Alan Turing',
        membership: 'trainee',
        competencies: [],
        hasProfileImage: false,
        laborordnungState: 'outdated',
        workingGroups: [],
        roomAccess: {
          hasAccess: null,
          since: null,
          earned: false,
          todo: 'none',
          conditions: [
            { id: 'membership', met: true },
            { id: 'open_days', met: false },
            { id: 'lab_rules', met: false },
          ],
          openDays: { semester: 'Autumn Open Days', signedUp: 1, minimum: 3, excused: false },
          missedSemester: null,
        },
        staffed: 1,
        booked: 0,
        staffedAsTrainee: 1,
        minimum: 3,
        minimumSource: 'membership',
        status: 'missing',
        missing: 2,
        lastOpenDayAt: null,
        memberSince: '2026-03-01',
      },
    ],
    totals: {
      supervisors: 2,
      profileImagesComplete: 1,
      laborordnungCurrent: 1,
      laborordnungOutdated: 1,
    },
  };
}

function personalDashboard() {
  return {
    person: { firstName: 'Ada', memberSince: '2025-01-01' },
  };
}

const deviceTypeId = '0192f6f8-743e-7c77-a349-cd07c3e8a960';
const kioskPolicyId = '0192f6f8-743e-7c77-a349-cd07c3e8a961';
const pairedManagedDeviceId = '0192f6f8-743e-7c77-a349-cd07c3e8a962';

function pairedDevice(name: string) {
  return {
    id: pairedManagedDeviceId,
    name,
    deviceTypeId,
    deviceTypeName: 'Entrance tablet',
    status: 'active',
    expiresAt: null,
    revokedAt: null,
    lastSeenAt: null,
    sessionPolicyId: kioskPolicyId,
    terminalEnabled: true,
    allowedApplicationModes: ['visitor_terminal'],
    checkInMethods: ['email_code'],
    checkOutMethods: [],
    allowTapCheckout: true,
    offerSurveysAtCheckout: false,
    kioskResetSeconds: 60,
    staffToolsEnabled: false,
    visitorUploads: {
      enabled: false,
      maxFileBytes: 100_000_000,
      maxFilesPerVisit: 10,
      allowedExtensions: ['stl', 'pdf'],
    },
    capabilities: [],
    version: 1,
    createdAt: '2026-11-09T10:00:00Z',
    updatedAt: '2026-11-09T10:00:00Z',
  };
}

async function json(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

function rgbBrightness(color: string) {
  const channels = color
    .match(/\d+(?:\.\d+)?/g)
    ?.slice(0, 3)
    .map(Number);
  if (!channels || channels.length !== 3) throw new Error(`Expected an RGB color, received ${color}.`);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

async function installApi(page: Page, state: ApiState) {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;

    // The header bell polls the unread count on every page.

    if (path === '/api/v1/notifications/unread-count') {
      await json(route, { unreadCount: 0, fresh: [], pinned: [] });

      return;
    }

    if (path === '/api/v1/auth/devices') return json(route, { items: [] });
    if (path === '/api/v1/auth/activity' && request.method() === 'POST') {
      await json(route, {
        idleExpiresAt: '2099-01-01T01:00:00Z',
        absoluteExpiresAt: '2099-01-02T00:00:00Z',
        postSessionDestination: 'login',
      });
      return;
    }

    if (path === '/api/v1/auth/oidc/providers' && request.method() === 'GET') {
      await json(route, { items: [] });
      return;
    }

    if (path === '/api/v1/public/config' && request.method() === 'GET') {
      await json(route, state.publicBranding ?? defaultPublicBrandingConfiguration());
      return;
    }

    if (path === '/api/v1/auth/me' && request.method() === 'GET') {
      if (!state.authenticated) {
        await json(route, { code: 'invalid_session', message: 'Sign in required.' }, 401);
        return;
      }
      await json(route, state.user ?? currentUser());
      return;
    }

    if (path === '/api/v1/auth/login' && request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({
        email: 'ada.login@example.test',
        password: 'correct horse battery staple',
      });
      state.authenticated = true;
      await route.fulfill({ status: 204 });
      return;
    }

    if (path === '/api/v1/auth/email-code' && request.method() === 'POST') {
      await route.fulfill({ status: 202 });
      return;
    }

    if (path === '/api/v1/auth/email-code/finish' && request.method() === 'POST') {
      await json(route, { waiting: true });
      return;
    }

    if (path === '/api/v1/auth/email-code/login' && request.method() === 'POST') {
      const body = request.postDataJSON() as { email: string; code: string };
      if (body.code !== '123456') {
        await json(route, { code: 'invalid_credentials', message: 'Invalid credentials.' }, 401);
        return;
      }
      state.authenticated = true;
      await route.fulfill({ status: 204 });
      return;
    }

    if (path === '/api/v1/auth/password' && request.method() === 'PUT') {
      if (state.expirePasswordChange) {
        state.authenticated = false;
        await json(route, { code: 'invalid_session', message: 'Sign in required.' }, 401);
        return;
      }
      await route.fulfill({ status: 204 });
      return;
    }

    if (path === `/api/v1/roles/${roleId}` && request.method() === 'GET' && state.role) {
      await json(route, state.role);
      return;
    }

    if (path === '/api/v1/roles' && request.method() === 'GET' && state.role) {
      await json(route, { items: [state.role, ...(state.extraRoles ?? [])], nextCursor: null });
      return;
    }

    if (path === '/api/v1/roles/effective-permissions' && request.method() === 'GET' && state.role) {
      await json(route, {
        items: [
          {
            roleId: state.role.id,
            roleVersion: state.role.version,
            permissionIds: state.role.permissionGrants.map((grant) => grant.permissionId),
          },
        ],
      });
      return;
    }

    if (path === '/api/v1/permissions' && request.method() === 'GET' && state.role) {
      await json(route, {
        items: state.role.permissionGrants.map(({ permissionId: id }) => ({
          id,
          description: `Description for ${id}.`,
        })),
      });
      return;
    }

    if (path === '/api/v1/laborordnung/confirmations' && request.method() === 'GET') {
      await json(route, { items: [], page: 1, pageSize: 25, total: 0 });
      return;
    }

    const emptySecondFactors = { enrolled: false, totp: null, passkeys: [], recoveryCodesRemaining: 0 };
    if (path === '/api/v1/auth/second-factors' && request.method() === 'GET') {
      await json(route, emptySecondFactors);
      return;
    }

    // The person page loads the account for its second factors.
    if (state.person?.account && path === `/api/v1/accounts/${state.person.account.id}` && request.method() === 'GET') {
      await json(route, { ...state.person.account, secondFactors: emptySecondFactors });
      return;
    }

    if (path === '/api/v1/managed-device-types' && request.method() === 'GET') {
      await json(route, { items: state.deviceTypes ?? [] });
      return;
    }

    if (path === '/api/v1/managed-devices' && request.method() === 'GET') {
      await json(route, { items: [], nextCursor: null });
      return;
    }

    if (path === '/api/v1/session-policies' && request.method() === 'GET') {
      await json(route, { items: state.sessionPolicies ?? [] });
      return;
    }

    if (path === '/api/v1/managed-devices/pairing' && request.method() === 'POST') {
      const body = request.postDataJSON() as { code: string; name: string };
      if (body.code !== 'K7F2QX') {
        await json(route, { code: 'pairing_code_invalid', message: 'The pairing code is invalid or has expired' }, 422);
        return;
      }
      const device = pairedDevice(body.name);
      state.pairedDevices = [...(state.pairedDevices ?? []), device];
      await json(route, device, 201);
      return;
    }

    const pairedDeviceId = path.match(/^\/api\/v1\/managed-devices\/([^/]+)(\/hardware)?$/);
    if (pairedDeviceId && pairedDeviceId[1] === pairedManagedDeviceId && request.method() === 'GET') {
      await json(
        route,
        pairedDeviceId[2]
          ? {
              deviceId: pairedManagedDeviceId,
              deviceName: 'Lobby kiosk',
              terminalEnabled: true,
              allowedApplicationModes: ['visitor_terminal'],
              sessionPolicyId: kioskPolicyId,
              configuredCapabilities: [],
              reportedCapabilities: [],
              effectiveCapabilities: [],
              platform: null,
              bridgeVersion: null,
              reportedAt: null,
            }
          : pairedDevice('Lobby kiosk'),
      );
      return;
    }

    if (state.person && path === `/api/v1/people/${state.person.id}` && request.method() === 'GET') {
      await json(route, state.person);
      return;
    }

    if (/^\/api\/v1\/people\/[^/]+\/statistics$/.test(path) && request.method() === 'GET') {
      await json(route, { memberSince: '2025-01-01', membership: null, openDaysStaffed: 3, openDayHours: 12 });
      return;
    }

    const makerspaceStatusPersonId = path.match(/^\/api\/v1\/people\/([^/]+)\/makerspace-status$/)?.[1];
    const mayReturnMakerspaceStatus =
      makerspaceStatusPersonId &&
      (state.person?.id === makerspaceStatusPersonId ||
        state.people?.some((person) => person.id === makerspaceStatusPersonId));
    if (makerspaceStatusPersonId && request.method() === 'GET') {
      await json(route, mayReturnMakerspaceStatus && state.makerspaceStatus ? state.makerspaceStatus : {});
      return;
    }

    if (path === '/api/v1/people/role-options' && request.method() === 'GET') {
      const roles = state.role ? [state.role, ...(state.extraRoles ?? [])] : [];
      await json(route, { items: roles.map(({ id, name, systemKey }) => ({ id, name, systemKey })) });
      return;
    }

    if (path === '/api/v1/people' && request.method() === 'GET') {
      const people = state.people ?? [];
      await json(route, { items: people, page: 1, pageSize: 25, total: people.length });
      return;
    }

    if (path === '/api/v1/open-day-periods' && request.method() === 'GET' && state.openDayPeriods) {
      await json(route, { items: state.openDayPeriods });
      return;
    }

    if (path === '/api/v1/me/dashboard' && request.method() === 'GET') {
      await json(route, state.personalDashboard ?? personalDashboard());
      return;
    }

    if (path === '/api/v1/laborordnung/status/me' && request.method() === 'GET') {
      await json(route, currentUser().laborordnungStatus);
      return;
    }

    if (path === '/api/v1/public/open-days' && request.method() === 'GET') {
      await json(route, { items: [] });
      return;
    }

    if (path === '/api/v1/supervisor-dashboard' && request.method() === 'GET' && state.supervisorDashboard) {
      await json(route, state.supervisorDashboard);
      return;
    }

    if (path.startsWith('/api/v1/supervisor-dashboard/people/') && request.method() === 'GET') {
      await json(route, {
        email: null,
        roomAccessHistory: [
          {
            id: roomAccessEntryId,
            hasAccess: false,
            note: 'Key card returned',
            recordedAt: '2026-08-01T10:00:00Z',
            recordedBy: 'Ada Lovelace',
          },
        ],
        earlierSemesters: [
          { periodId: '0192f6f8-743e-7c77-a349-cd07c3e8a952', name: 'Summer', staffed: 2, excused: false },
        ],
      });
      return;
    }

    if (path === `/api/v1/open-day-periods/${openDayPeriodId}/open-days` && request.method() === 'GET') {
      await json(route, { period: openDayPeriod(), items: [], timeZone: 'Europe/Vienna' });
      return;
    }

    if (path === `/api/v1/open-day-periods/${openDayPeriodId}/series` && request.method() === 'GET') {
      await json(route, { items: [] });
      return;
    }

    if (path === `/api/v1/open-day-periods/${openDayPeriodId}/calendar-context` && request.method() === 'GET') {
      await json(route, {
        timeZone: 'Europe/Vienna',
        countryCode: 'AT',
        subdivisionCode: null,
        languageCode: 'en',
        entries: [],
        academicBreaks: [],
      });
      return;
    }

    if (path === '/api/v1/staffing-rules' && request.method() === 'GET') {
      await json(route, state.staffingRules ?? staffingRules());
      return;
    }

    if (path === '/api/v1/oidc/providers' && request.method() === 'GET') {
      await route.fulfill({ json: { items: [] } });
      return;
    }

    if (path === '/api/v1/me/guides') return route.fulfill({ json: welcomeTourSeen });
    if (path === '/api/v1/me/preferences') return route.fulfill({ json: { items: [] } });
    throw new Error(`Unexpected API request: ${request.method()} ${path}`);
  });
}

async function expectNoSeriousAccessibilityViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
}

async function expectNoHorizontalPageOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
}

async function expectNoVerticalPageOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    clientHeight: document.documentElement.clientHeight,
    scrollHeight: document.documentElement.scrollHeight,
  }));
  expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.clientHeight);
}

async function expectShellHeaderAndContentAligned(page: Page) {
  // The title stands in the application header, in line with the content, which starts right below it.
  const appHeader = page.locator('.cds--header');
  const title = appHeader.locator('.page-header__title');
  const content = page.locator('[data-page-shell] > .page-shell__content');
  const [appHeaderBounds, titleBounds, contentBounds] = await Promise.all([
    appHeader.boundingBox(),
    title.boundingBox(),
    content.boundingBox(),
  ]);
  if (!appHeaderBounds || !titleBounds || !contentBounds) throw new Error('Could not measure the page shell.');
  expect(Math.abs(titleBounds.x - contentBounds.x)).toBeLessThanOrEqual(1);
  expect(contentBounds.y - (appHeaderBounds.y + appHeaderBounds.height)).toBeLessThanOrEqual(64);
}

test('signs in, renders the protected shell, and passes an accessibility scan', async ({ page }) => {
  const state: ApiState = {
    authenticated: false,
    user: currentUser(['people.read.all', 'roles.read', 'people.update.self']),
  };
  await installApi(page, state);

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Makerspace' })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);

  await page.getByLabel('Email').fill('ada.login@example.test');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: /^(Still up|Good (morning|afternoon|evening)), Ada$/ })).toBeVisible();
  await expect(page.getByLabel('Breadcrumb')).toHaveCount(0);
  await expect(page.locator('[data-page-shell]')).toHaveAttribute('data-page-width', 'wide');
  await expectShellHeaderAndContentAligned(page);
  await expectNoHorizontalPageOverflow(page);
  await expectNoVerticalPageOverflow(page);
  await expect(page.getByRole('heading', { name: /^(Still up|Good (morning|afternoon|evening)), Ada$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('Administration', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skipLink).toHaveAttribute('href', '#main-content');
  await skipLink.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await expectNoSeriousAccessibilityViolations(page);
});

for (const [colorScheme, width] of [
  ['light', 1440],
  ['dark', 390],
] as const) {
  test(`shows the sign-in page with its scene in ${colorScheme} mode at ${width}px`, async ({ page }) => {
    await installApi(page, { authenticated: false, user: currentUser([]) });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 844 });

    await page.goto('/login');
    await expect(page.locator('.login-page__canvas')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play animation' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    // Style sheets of lazily loaded pages repeat Carbon's button rules after the app's own.
    await page.addStyleTag({ content: '.cds--btn { inline-size: max-content; max-inline-size: 20rem; }' });
    const field = await visibleBoundingBox(page.getByLabel('Email', { exact: true }), 'email field');
    const alternative = await visibleBoundingBox(
      page.getByRole('button', { name: 'Sign in by email' }),
      'email sign-in button',
    );
    expect(alternative.width).toBeCloseTo(field.width, 0);
    await expectNoHorizontalPageOverflow(page);
    await expectNoSeriousAccessibilityViolations(page);
  });
}

test('shows the People navigation and exposes self-service profile access', async ({ page }) => {
  await installApi(page, {
    authenticated: true,
    user: currentUser(['people.read.all', 'people.update.self']),
  });

  await page.goto('/people');
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'People', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await expectNoSeriousAccessibilityViolations(page);

  const profileMenuButton = page.getByRole('button', {
    name: 'Open profile menu for Ada Lovelace',
  });
  await profileMenuButton.click();
  await expect(page.getByRole('button', { name: 'Close profile menu for Ada Lovelace' })).toBeVisible();
  await page.getByRole('link', { name: 'Profile', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(profileMenuButton).toBeFocused();

  await profileMenuButton.click();
  await page.getByRole('link', { name: 'Profile', exact: true }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'Ada Lovelace', level: 1 })).toBeVisible();
  // Changing the picture has its own permission.
  await expect(page.getByRole('button', { name: /(Add|Change) picture/ })).toHaveCount(0);
  await expect(page.getByRole('form', { name: 'Details' }).getByLabel('Phone')).toBeEditable();
  await expect(page.getByLabel('Matriculation number')).toHaveCount(0);
  await expectNoSeriousAccessibilityViolations(page);

  await page.getByRole('tab', { name: 'Sign-in & security' }).click();
  await expect(page).toHaveURL(/\/profile\?tab=security$/);
  await expect(page.getByRole('heading', { name: 'How you sign in' })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
});

test('shows Lab Rules between roles and a centered Status column', async ({ page }) => {
  // The tag marks the Supervisor membership role by its system key, whatever the role is called.
  const role = { ...customRole(), name: 'Supervisor', systemKey: 'supervisor' };
  const person = managedPerson(role);
  await installApi(page, {
    authenticated: true,
    people: [person],
    makerspaceStatus: personMakerspaceStatus(),
    role,
    user: currentUser(['people.read.all', 'accounts.read', 'roles.read', 'laborordnung.confirmations.read']),
  });

  await page.goto('/people');
  const rolesHeader = page.getByRole('columnheader', { name: 'Roles' });
  const labRulesHeader = page.getByRole('columnheader', { name: 'Lab Rules' });
  const statusHeader = page.getByRole('columnheader', { name: 'Status' });
  const personRow = page.getByRole('row', { name: /Grace Hopper/ });
  const statusTag = personRow.getByText('Active', { exact: true });
  const statusCell = statusTag.locator('xpath=ancestor::td[1]');
  await expect(personRow.getByText('Acknowledgement outdated')).toBeVisible();
  const [rolesBounds, labRulesBounds, headerBounds, cellBounds, tagBounds] = await Promise.all([
    rolesHeader.boundingBox(),
    labRulesHeader.boundingBox(),
    statusHeader.boundingBox(),
    statusCell.boundingBox(),
    statusTag.boundingBox(),
  ]);
  if (!rolesBounds || !labRulesBounds || !headerBounds || !cellBounds || !tagBounds) {
    throw new Error('Could not measure the Directory table column alignment.');
  }
  expect(rolesBounds.x).toBeLessThan(labRulesBounds.x);
  expect(labRulesBounds.x).toBeLessThan(headerBounds.x);
  expect(await statusHeader.evaluate((element) => getComputedStyle(element).textAlign)).toBe('center');
  expect(Math.abs(cellBounds.x + cellBounds.width / 2 - (tagBounds.x + tagBounds.width / 2))).toBeLessThanOrEqual(1);
  await expect(personRow.getByLabel(`${role.name}, supervisor role`)).toHaveClass(/cds--tag--blue/);
});

test('opens responsive Directory filters for roles, Lab Rules, and account status', async ({ page }) => {
  const role = customRole();
  await installApi(page, {
    authenticated: true,
    role,
    user: currentUser(['people.read.all', 'accounts.read', 'roles.read', 'laborordnung.confirmations.read']),
  });

  await page.goto('/people');
  const filterButton = page.getByRole('button', { name: 'Filters', exact: true });
  await expect(filterButton).toHaveAttribute('aria-expanded', 'false');
  await filterButton.click();
  await expect(filterButton).toHaveAttribute('aria-expanded', 'true');

  const filters = page.getByRole('group', { name: 'People filters' });
  const roleFilter = filters.getByRole('group', { name: 'Role' });
  const labRulesFilter = filters.getByRole('group', { name: 'Lab Rules' });
  const statusFilter = filters.getByRole('group', { name: 'Status' });
  await expect(roleFilter).toBeVisible();
  await expect(labRulesFilter).toBeVisible();
  await expect(statusFilter).toBeVisible();
  await expectNoHorizontalPageOverflow(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.app-main')).toHaveCSS('margin-inline-start', '0px');
  await expect(filters).toBeVisible();
  const [roleBounds, labRulesBounds, statusBounds] = await Promise.all([
    roleFilter.boundingBox(),
    labRulesFilter.boundingBox(),
    statusFilter.boundingBox(),
  ]);
  if (!roleBounds || !labRulesBounds || !statusBounds) {
    throw new Error('Could not measure the Directory filter layout.');
  }
  expect(Math.abs(roleBounds.x - labRulesBounds.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(labRulesBounds.x - statusBounds.x)).toBeLessThanOrEqual(1);
  expect(roleBounds.y).toBeLessThan(labRulesBounds.y);
  expect(labRulesBounds.y).toBeLessThan(statusBounds.y);
  await expectNoHorizontalPageOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);
});

test('renders the Staffing people table with to-dos, filters and a person panel', async ({ page }) => {
  await installApi(page, {
    authenticated: true,
    supervisorDashboard: supervisorDashboard(),
    openDayPeriods: [openDayPeriod()],
    user: currentUser(['supervisor_dashboard.read', 'people.read.all', 'open_days.read']),
  });

  const photo = `/api/v1/people/${managedPersonId}/profile-image`;
  await page.route(`**${photo}`, (route) => route.fulfill({ path: 'public/brand/htumkr-symbol.png' }));

  await page.goto('/people/staffing');
  await expect(page.getByRole('heading', { name: 'Staffing', level: 1 })).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Staffing sections' });
  await expect(tabs.getByRole('tab', { name: 'People' })).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.getByRole('tab', { name: 'Rules' })).toBeVisible();

  // A to-do card names who has earned access again; without open_days.manage it only informs.
  const give = page.getByRole('region', { name: /Give room access/ });
  await expect(give.getByText('Grace Hopper')).toBeVisible();
  await expect(give.getByText('3 of 2 open days')).toBeVisible();
  await expect(page.getByRole('button', { name: /Mark as given/ })).toHaveCount(0);

  const table = page.getByRole('table', { name: 'People this semester' });
  for (const name of ['Person', 'Room access', 'Open days', 'Last and next']) {
    await expect(table.getByRole('columnheader', { name, exact: true })).toBeVisible();
  }
  const grace = table.getByRole('row', { name: /Grace Hopper/ });
  await expect(grace.getByText('No access')).toBeVisible();
  await expect(grace.locator('img')).toHaveAttribute('src', photo);
  await expect(grace.getByText('Has earned it')).toBeVisible();
  await expect(grace.getByText('3 of 2')).toBeVisible();
  await expect(grace.getByText('Supervisor · Workshop supervisors · Laser')).toBeVisible();
  const alan = table.getByRole('row', { name: /Alan Turing/ });
  await expect(alan.getByText('Not recorded')).toBeVisible();
  await expect(alan.locator('[data-drawn-picture]')).toBeVisible();
  await expect(alan.getByText('1 of 3')).toBeVisible();
  await expect(alan.getByText('Nothing coming up')).toBeVisible();
  await expect(alan.getByText('Lab rules not confirmed')).toBeVisible();
  // Everybody fits on one page, so there is no paging bar.
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(page.locator('.st-table .cds--pagination')).toHaveCount(0);
  await expectNoHorizontalPageOverflow(page);

  // A quick filter narrows the table to its people; the Filters button shows a red count.
  const below = page.getByRole('button', { name: 'Below minimum', exact: true });
  await below.click();
  await expect(table.getByRole('row', { name: /Grace Hopper/ })).toHaveCount(0);
  await expect(table.getByRole('row', { name: /Alan Turing/ })).toBeVisible();
  const filterButton = page.getByRole('button', { name: /^Filters/ });
  await expect(filterButton.getByLabel('1 applied')).toBeVisible();
  await below.click();
  await filterButton.click();
  const filters = page.getByRole('group', { name: 'Staffing filters' });
  for (const name of ['Room access', 'System role', 'Open days', 'Training', 'Lab rules']) {
    await expect(filters.getByRole('group', { name, exact: true })).toBeVisible();
  }
  // The to-do lists above the table set their filter themselves.
  for (const name of ['To do', 'Extra role']) {
    await expect(filters.getByRole('group', { name, exact: true })).toHaveCount(0);
  }
  await filters.getByRole('checkbox', { name: '3D printing' }).check({ force: true });
  await expect(table.getByRole('row', { name: /Alan Turing/ })).toHaveCount(0);
  await filters.getByRole('button', { name: 'Clear filters' }).click();
  await page.keyboard.press('Escape');

  // A row opens the person in the fixed panel.
  await table.getByRole('button', { name: /Alan Turing/ }).click();
  const panel = page.locator('aside[aria-label="Person details"]');
  await expect(panel.getByRole('heading', { name: 'Alan Turing' })).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Conditions for room access' })).toContainText('1 of 3');
  await expect(panel.getByText('Ada Lovelace: Key card returned')).toBeVisible();
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.app-main')).toHaveCSS('margin-inline-start', '0px');
  await expectNoHorizontalPageOverflow(page);
});

test('records room access for several people at once and undoes it', async ({ page }) => {
  const bodies: unknown[] = [];
  await installApi(page, {
    authenticated: true,
    supervisorDashboard: supervisorDashboard(),
    openDayPeriods: [openDayPeriod()],
    user: currentUser(['supervisor_dashboard.read', 'open_days.manage', 'people.roles.assign']),
  });
  await page.route('**/api/v1/room-access-entries', async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ json: { entryIds: [roomAccessEntryId] } });
  });
  await page.route('**/api/v1/room-access-entries/withdraw', async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/people/staffing');
  await page.getByRole('checkbox', { name: 'Select everyone on this page' }).check({ force: true });
  await expect(page.getByText('2 selected')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make supervisor (1)' })).toBeAttached();
  await expectNoHorizontalPageOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);
  await page.getByRole('button', { name: 'Access given' }).click();
  await expect(page.getByText('1 person: access given')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect
    .poll(() => bodies)
    .toEqual([{ personIds: [managedPersonId, traineePersonId], hasAccess: true }, { entryIds: [roomAccessEntryId] }]);
});

test('keeps the actions for selected people in view while the list scrolls', async ({ page }) => {
  const role = customRole();
  await installApi(page, {
    authenticated: true,
    people: Array.from({ length: 40 }, (_, index) => ({
      ...managedPerson(role),
      id: `${managedPersonId.slice(0, -2)}${10 + index}`,
      lastName: `Hopper ${10 + index}`,
    })),
    role,
    user: currentUser(['people.read.all', 'people.roles.assign', 'people.create', 'accounts.read', 'roles.read']),
  });
  const row = page.getByRole('row').nth(15);
  const bar = page.locator('.cds--batch-actions--active');
  const head = page.getByRole('columnheader', { name: 'Name' });
  const top = async (target: Locator) => Math.round((await target.boundingBox())!.y);

  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto('/people');
  await page
    .getByRole('checkbox', { name: /^Select row/ })
    .first()
    .check({ force: true });
  await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect.poll(() => top(bar)).toBe(48);
  await expect.poll(() => top(head)).toBe(96);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click({ trial: true });

  // On phones the toolbar has several rows, only the bar stays, below the row with the page title.
  await page.setViewportSize({ width: 390, height: 844 });
  await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const header = page.locator('.page-header-row');
  await expect.poll(async () => (await top(bar)) - (await top(header)) - (await header.boundingBox())!.height).toBe(0);

  // Without a selection the toolbar scrolls away again.
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => top(page.getByRole('searchbox', { name: 'Search people' }))).toBeLessThan(0);
});

test('shows the staffing rules read-only without open_days.manage', async ({ page }) => {
  await installApi(page, {
    authenticated: true,
    supervisorDashboard: supervisorDashboard(),
    openDayPeriods: [openDayPeriod()],
    user: currentUser(['supervisor_dashboard.read', 'open_days.read']),
  });

  await page.goto('/people/staffing?tab=rules');
  const tabs = page.getByRole('tablist', { name: 'Staffing sections' });
  await expect(tabs.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('radio', { name: 'Every timeslot counts' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'End of the period' })).toBeChecked();
  await expect(page.getByLabel('Open days per semester for Workshop supervisors')).toHaveValue('1');
  await expect(page.getByRole('button', { name: 'Save rules' })).toHaveCount(0);
  await expectNoHorizontalPageOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);
});

test('shows the whole role menu above the Assign role modal instead of clipping it', async ({ page }) => {
  const role = customRole();
  const person = managedPerson(role);
  const extraRoles = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'].map((name, index) => ({
    ...customRole(),
    id: `0192f6f8-743e-7c77-a349-cd07c3e8a9${40 + index}`,
    name: `${name} crew`,
  }));
  await installApi(page, {
    authenticated: true,
    person,
    makerspaceStatus: personMakerspaceStatus(),
    role,
    extraRoles,
    user: currentUser(['people.read.all', 'people.roles.assign', 'roles.read', 'roles.manage']),
  });

  await page.goto(`/people/${person.id}?tab=account`);
  await page.getByRole('button', { name: 'Add role' }).click();
  await page.locator('#assign-role').click();
  const options = page.getByRole('option');
  await expect(options).toHaveCount(extraRoles.length);
  // Carbon limits the list height and scrolls it; what matters is that it is not cut off by the modal.
  const modal = await visibleBoundingBox(
    page.locator('.cds--modal-container', { has: page.locator('#assign-role') }),
    'modal',
  );
  const menu = await visibleBoundingBox(page.getByRole('listbox'), 'role menu');
  expect(menu.y + menu.height).toBeGreaterThan(modal.y + modal.height);
  for (const option of (await options.all()).slice(0, 5)) {
    const box = await visibleBoundingBox(option, 'role option');
    const hit = await option.evaluate(
      (element, point) => element.contains(document.elementFromPoint(point.x, point.y)),
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    expect(hit).toBe(true);
  }
});

test('renders the responsive person detail hierarchy and functional tabs', async ({ page }) => {
  const role = customRole();
  const person = managedPerson(role);
  await installApi(page, {
    authenticated: true,
    person,
    makerspaceStatus: personMakerspaceStatus(),
    role,
    user: currentUser([
      'people.read.all',
      'people.read.matriculation',
      'people.update.all',
      'people.profile_image.update.all',
      'accounts.read',
      'accounts.password.reset',
      'people.roles.assign',
      'roles.read',
      'open_days.read_assignments',
      'laborordnung.confirmations.read',
    ]),
  });

  await page.goto(`/people/${person.id}`);
  await expect(page.getByRole('heading', { name: 'Grace Hopper' })).toBeVisible();
  await expect(
    page.locator('.page-header__tabs').getByRole('tablist', { name: 'Person detail sections' }),
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('list', { name: 'Open days' })).toBeVisible();

  // The details stand beside the rest on a wide screen and below it on a phone.
  const main = page.locator('.person-page__main');
  const details = page.getByRole('form', { name: 'Details' });
  const [mainWide, detailsWide] = [
    await visibleBoundingBox(main, 'main column'),
    await visibleBoundingBox(details, 'details'),
  ];
  expect(detailsWide.x).toBeGreaterThanOrEqual(mainWide.x + mainWide.width);
  await expect(details.getByLabel('Phone')).toBeEditable();
  await expectNoHorizontalPageOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);

  await page.setViewportSize({ width: 390, height: 844 });
  // The columns take a moment to follow the new width.
  await expect
    .poll(async () => {
      const mainPhone = await visibleBoundingBox(main, 'main column on a phone');
      const detailsPhone = await visibleBoundingBox(details, 'details on a phone');
      return detailsPhone.y - (mainPhone.y + mainPhone.height);
    })
    .toBeGreaterThanOrEqual(0);
  await expect(page.locator('.app-main')).toHaveCSS('margin-left', '0px');
  await expectNoHorizontalPageOverflow(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByRole('tab', { name: 'Overview' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Statistics' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('12 hours staffed')).toBeVisible();
  await expectNoSeriousAccessibilityViolations(page);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Account & roles' })).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(new RegExp(`/people/${person.id}\\?tab=account$`));
  await expect(page.getByRole('heading', { name: 'Lab Rules confirmations' })).toBeVisible();
  await expectNoHorizontalPageOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);
  await page.getByRole('button', { name: 'Send reset code' }).click();
  await expect(page.getByRole('dialog').getByText('Send a password reset code?')).toBeVisible();
});

function openDayPeriod() {
  return {
    id: openDayPeriodId,
    name: 'Winter Semester 2026/27',
    startsOn: '2026-10-01',
    endsOn: '2027-01-31',
    signUpDeadline: null,
    status: 'published',
    totalOpenDays: 44,
    fullyStaffedCount: 12,
    needsStaffCount: 32,
    openSupervisorPositions: 85,
    cancelledCount: 1,
    myAssignmentCount: 2,
    version: 1,
    createdAt: '2026-09-01T10:00:00Z',
    updatedAt: '2026-09-01T10:00:00Z',
  };
}

for (const width of [390, 1440]) {
  test(`shows who is here and their details at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installApi(page, {
      authenticated: true,
      user: currentUser(['attendance.read', 'attendance.assist', 'attendance.correct']),
    });
    await page.route('**/api/v1/visits*', (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: '0192f6f8-743e-7c77-a349-cd07c3e8a961',
              personId: '0192f6f8-743e-7c77-a349-cd07c3e8a962',
              displayName: 'Grace Hopper',
              checkedInAt: new Date().toISOString(),
              checkedOutAt: null,
              status: 'checked_in',
              checkInMethod: 'pin',
              checkOutMethod: null,
              admissionDecision: 'admitted',
              correctionReason: null,
              membership: 'visitor',
              labRulesOpen: true,
              version: 1,
            },
          ],
        },
      }),
    );

    await page.goto('/attendance');
    await expect(page.getByText('Lab Rules open')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check out Grace Hopper' })).toBeVisible();
    await expectNoHorizontalPageOverflow(page);
    await expectNoSeriousAccessibilityViolations(page);

    // Beside the list the details are always there; on a phone they open as a sheet.
    if (width === 390)
      await page
        .getByRole('cell', { name: /Grace Hopper/ })
        .getByRole('button')
        .first()
        .click();
    const panel = page.locator('.attendance-panel');
    await expect(panel.getByRole('heading', { name: 'Grace Hopper' })).toBeVisible();
    await panel.getByRole('button', { name: 'More for Grace Hopper' }).click();
    await page.getByRole('menuitem', { name: 'Remove check-in' }).click();
    await expect(page.getByRole('dialog', { name: 'Remove the check-in of Grace Hopper?' })).toBeVisible();
  });
}

test('puts the period actions into the table toolbar next to the Periods and Breaks tabs', async ({ page }) => {
  await installApi(page, {
    authenticated: true,
    openDayPeriods: [],
    user: currentUser(['open_days.read', 'open_days.manage']),
  });

  await page.goto('/open-days');
  const toolbar = page.getByRole('group', { name: 'Periods toolbar' });
  const sections = page.getByRole('tablist', { name: 'Open Days sections' });
  await expect(sections.getByRole('tab', { name: 'Periods' })).toHaveAttribute('aria-selected', 'true');
  await expect(sections.getByRole('tab', { name: 'Breaks' })).toBeVisible();
  await expect(toolbar.getByPlaceholder('Search periods')).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'New period' })).toBeVisible();
  await expect(page.getByText('No periods yet')).toBeVisible();
  await expectShellHeaderAndContentAligned(page);
  await expectNoHorizontalPageOverflow(page);
});

test('renders Open Day periods as an accessible table with a panel and without overflow', async ({ page }) => {
  await installApi(page, {
    authenticated: true,
    openDayPeriods: [openDayPeriod()],
    user: currentUser(['open_days.read', 'open_days.manage']),
  });

  await page.goto('/open-days');
  const table = page.getByRole('table', { name: 'Periods' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(2);
  for (const name of ['Period', 'Status', 'Open days', 'Fully staffed', 'Open supervisor places', 'Sign-up deadline']) {
    await expect(table.getByRole('columnheader', { name, exact: true })).toBeVisible();
  }
  const row = table.getByRole('row', { name: /Winter Semester 2026\/27/ });
  await expect(row.getByText('Published')).toBeVisible();
  await expect(row.getByText('85', { exact: true })).toBeVisible();
  await expect(row.getByText('Default')).toBeVisible();
  await expect(table.getByRole('checkbox')).toHaveCount(0);
  await expectNoHorizontalPageOverflow(page);

  await table.getByRole('button', { name: /Winter Semester 2026\/27/ }).click();
  const panel = page.locator('aside[aria-label="Period details"]');
  await expect(panel.getByRole('heading', { name: 'Winter Semester 2026/27' })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Open schedule' })).toHaveAttribute(
    'href',
    `/open-days/${openDayPeriodId}`,
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.app-main')).not.toHaveClass(/app-main--nav-expanded/);
  await expect(page.locator('.app-main')).toHaveCSS('margin-left', '0px');
  await expectNoHorizontalPageOverflow(page);
  await expect(page.getByRole('button', { name: 'New period' })).toBeVisible();
});

test('wraps a long name in the page header at 390px without page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const person = {
    ...managedPerson(),
    firstName: 'Grace Alexandra Extremely-Long',
    lastName: 'Hopper-Murray-Researcher',
  };
  await installApi(page, {
    authenticated: true,
    person,
    user: currentUser(['people.read.all', 'people.update.all']),
  });

  await page.goto(`/people/${person.id}`);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toBeVisible();
  // The whole name can be read: it wraps instead of ending in an ellipsis.
  expect(await heading.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(page.getByLabel('Breadcrumb').getByRole('link', { name: 'People' })).toBeVisible();
  await expectNoHorizontalPageOverflow(page);

  await page.getByRole('tab', { name: 'Statistics' }).click();
  await expect(page.getByText('12 hours staffed')).toBeVisible();
  await expectNoHorizontalPageOverflow(page);
});

test('keeps the page header readable over light, dark, and detailed backgrounds', async ({ page }) => {
  const state: ApiState = { authenticated: true, user: currentUser() };
  await installApi(page, state);
  const base = defaultPublicBrandingConfiguration();
  const backgrounds = [
    {
      name: 'light',
      color: '#f4f4f4',
      image:
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#f4f4f4"/></svg>',
    },
    {
      name: 'dark',
      color: '#080808',
      image:
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#080808"/></svg>',
    },
    {
      name: 'detailed',
      color: '#111621',
      image:
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#111621"/><path d="M0 0L80 80M80 0L0 80M40 0V80M0 40H80" stroke="#ffbf3d" stroke-width="5"/><circle cx="40" cy="40" r="18" fill="#57569f"/></svg>',
    },
  ];

  for (const [index, background] of backgrounds.entries()) {
    const imageUrl = `data:image/svg+xml;base64,${Buffer.from(background.image).toString('base64')}`;
    state.publicBranding = {
      ...base,
      colors: { ...base.colors, background: background.color },
      assets: { ...base.assets, applicationBackgroundUrl: imageUrl },
      version: index + 10,
    };

    await page.goto(`/dashboard?background=${background.name}`);
    await expect(page.getByRole('heading', { name: /, Ada$/ })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--app-background-image')))
      .toContain('data:image/svg+xml');

    // The title stands on the dark application header, not on the background image.
    await expect(page.locator('.cds--header').getByRole('heading', { level: 1 })).toBeVisible();

    const contrast = await new AxeBuilder({ page }).include('.page-header').withRules(['color-contrast']).analyze();
    expect(contrast.violations).toEqual([]);
  }
});

test('keeps the sign-up button of a free open day inside the dashboard tile on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await installApi(page, { authenticated: true, user: currentUser(['open_days.read', 'open_days.signup']) });
  const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  await page.route('**/api/v1/me/dashboard', (route) =>
    json(route, {
      person: { firstName: 'Ada', memberSince: '2025-01-01' },
      staffing: {
        kind: 'supervisor',
        semester: {
          periodId: '0192f6f8-743e-7c77-a349-cd07c3e8a932',
          name: 'Autumn',
          startsOn: '2026-10-01',
          endsOn: '2027-01-31',
          signUpBy: '2026-11-15',
        },
        minimum: 2,
        traineeThreshold: 3,
        staffed: 0,
        booked: 0,
        staffedAsTrainee: 0,
        days: [],
        status: 'missing',
        missing: 2,
        nextOpenDay: null,
        nextOpenPlace: {
          openDayId: '0192f6f8-743e-7c77-a349-cd07c3e8b001',
          periodId: '0192f6f8-743e-7c77-a349-cd07c3e8b005',
          requirementId: '0192f6f8-743e-7c77-a349-cd07c3e8b003',
          startsAt: inHours(50),
          endsAt: inHours(54),
          freePlaces: 2,
        },
      },
      comingUp: [
        {
          kind: 'open_day',
          id: '0192f6f8-743e-7c77-a349-cd07c3e8b006',
          openDayId: '0192f6f8-743e-7c77-a349-cd07c3e8b007',
          timeslotId: '0192f6f8-743e-7c77-a349-cd07c3e8b008',
          title: 'Autumn',
          startsAt: inHours(20),
          endsAt: inHours(24),
        },
        {
          kind: 'event_shift',
          id: '0192f6f8-743e-7c77-a349-cd07c3e8b009',
          eventId: '0192f6f8-743e-7c77-a349-cd07c3e8b00a',
          publicId: 'maker-faire',
          title: 'Maker Faire – Setup',
          eventTitle: 'Maker Faire',
          shiftName: 'Setup',
          positionName: 'Helper',
          startsAt: inHours(70),
          endsAt: inHours(74),
        },
      ],
    }),
  );

  await page.goto('/dashboard');
  const tile = page.locator('[data-guide="dashboard-next-up"]');
  const [box, text, button] = await Promise.all([
    visibleBoundingBox(tile, 'Next up'),
    visibleBoundingBox(tile.getByText('2 places free'), 'free open day'),
    visibleBoundingBox(page.getByRole('button', { name: 'Sign up as supervisor' }), 'sign-up action'),
  ]);
  expect(button.x).toBeGreaterThanOrEqual(text.x + text.width);
  expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width + 1);
  const accessibility = await new AxeBuilder({ page }).include('.db-side').analyze();
  expect(accessibility.violations).toEqual([]);
  await expectNoHorizontalPageOverflow(page);
});

test('shows a notification dialog over the whole shell and keeps the page in place', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await installApi(page, { authenticated: true, user: currentUser() });
  await page.goto('/dashboard');
  const heading = page.getByRole('heading', { level: 1 });
  const before = await visibleBoundingBox(heading, 'page heading');

  await page.route('**/api/v1/notifications/unread-count', (route) =>
    json(route, {
      unreadCount: 1,
      fresh: [],
      pinned: [
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8c001',
          appearance: 'dialog',
          level: 'info',
          title: 'You were assigned to an open day',
          body: 'You were assigned to the timeslot 09:00–12:00.',
          link: null,
          button: { kind: 'none', label: null, link: null },
          toastSeconds: null,
          onlyButtonCloses: false,
          allowLater: false,
          createdAt: '2026-11-09T20:00:00Z',
        },
      ],
    }),
  );
  await page.route('**/api/v1/notifications/*/seen', (route) => route.fulfill({ status: 204 }));
  await page.reload();
  const dialog = page.getByRole('dialog').filter({ hasText: 'You were assigned to an open day' });
  await expect(dialog).toBeVisible();

  // The backdrop covers the viewport, header included, and the page stays where it was beneath it.
  const backdrop = await visibleBoundingBox(page.locator('.notification-dialog'), 'dialog backdrop');
  expect(backdrop).toEqual({ x: 0, y: 0, width: 1280, height: 800 });
  const beneath = await visibleBoundingBox(heading, 'page heading under the dialog');
  expect(beneath.y).toBeCloseTo(before.y, 0);
});

test('collapses and opens the SideNav at the responsive breakpoint', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installApi(page, { authenticated: true, user: currentUser() });

  await page.goto('/dashboard');
  const menuButton = page.getByRole('button', { name: 'Open navigation' });
  await expect(menuButton).toBeVisible();
  await menuButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Close navigation' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
  await expect(page.locator('#main-content')).toBeFocused();
});

test('keeps only one of the narrow navigation and the header panels open', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installApi(page, { authenticated: true, user: currentUser() });

  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();

  await page.getByRole('button', { name: 'Open profile menu for Ada Lovelace' }).click();
  await expect(page.getByRole('button', { name: 'Close profile menu for Ada Lovelace' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();

  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('button', { name: 'Close navigation' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open profile menu for Ada Lovelace' })).toBeVisible();
});

test('shows an accessible destructive confirmation before deleting a custom role', async ({ page }) => {
  const role = customRole();
  await installApi(page, {
    authenticated: true,
    role,
    user: currentUser(role.permissionGrants.map((grant) => grant.permissionId)),
  });

  await page.goto('/settings/roles');
  await expect(page.getByRole('heading', { name: 'Roles & Permissions' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Effective permissions' })).toHaveCount(0);
  await expect(page.getByText('Legend:')).toHaveCount(0);
  const editableActiveState = page.locator('.roles-access-control__option--active').first();
  const restingBackground = await editableActiveState.evaluate((element) => getComputedStyle(element).backgroundColor);
  await editableActiveState.hover();
  const hoverBackground = await editableActiveState.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(rgbBrightness(hoverBackground)).toBeLessThan(rgbBrightness(restingBackground));
  await page.getByRole('button', { name: 'Set View all people for Workshop supervisors to Conditional' }).click();
  const [toolbarBounds, searchBounds, filterBounds, createBounds, discardBounds, saveBounds] = await Promise.all([
    page.locator('.roles-toolbar').boundingBox(),
    page.locator('.roles-toolbar__search').boundingBox(),
    page.getByRole('button', { name: 'Filter permissions' }).boundingBox(),
    page.getByRole('button', { name: 'Create role' }).boundingBox(),
    page.getByRole('button', { name: 'Discard changes' }).boundingBox(),
    page.getByRole('button', { name: 'Review and save' }).boundingBox(),
  ]);
  if (!toolbarBounds || !searchBounds || !filterBounds || !createBounds || !discardBounds || !saveBounds) {
    throw new Error('Could not measure role editor toolbar and actions.');
  }
  expect(Math.abs(toolbarBounds.height - 48)).toBeLessThanOrEqual(1);
  expect(Math.abs(searchBounds.height - toolbarBounds.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(filterBounds.height - toolbarBounds.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(createBounds.height - toolbarBounds.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(discardBounds.height - toolbarBounds.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(saveBounds.height - toolbarBounds.height)).toBeLessThanOrEqual(1);
  expect(discardBounds.width).toBeLessThan(200);
  expect(saveBounds.width).toBeLessThan(200);
  expect(searchBounds.x).toBeLessThan(filterBounds.x);
  expect(filterBounds.x).toBeLessThan(discardBounds.x);
  expect(discardBounds.x).toBeLessThan(saveBounds.x);
  expect(saveBounds.x).toBeLessThan(createBounds.x);
  // The search is open from the start and fills the room up to the filter; focus moves nothing.
  await page.getByRole('searchbox', { name: 'Search permissions' }).focus();
  const [expandedSearchBounds, expandedFilterBounds] = await Promise.all([
    page.locator('.roles-toolbar__search').boundingBox(),
    page.getByRole('button', { name: 'Filter permissions' }).boundingBox(),
  ]);
  expect(expandedFilterBounds?.x).toBe(filterBounds.x);
  expect(expandedSearchBounds?.x).toBe(toolbarBounds.x);
  expect(
    expandedSearchBounds && expandedFilterBounds
      ? Math.abs(expandedSearchBounds.x + expandedSearchBounds.width - expandedFilterBounds.x)
      : Number.POSITIVE_INFINITY,
  ).toBeLessThanOrEqual(1);
  await expect(page.locator('.roles-matrix thead')).toHaveCount(0);
  await page.locator('.roles-matrix-scroll').evaluate((element) => {
    element.scrollTop = 300;
  });
  const scrolledToolbarBounds = await page.locator('.roles-toolbar').boundingBox();
  expect(scrolledToolbarBounds?.y).toBe(toolbarBounds.y);
  const createIconBounds = await page.getByRole('button', { name: 'Create role' }).locator('svg').boundingBox();
  if (!createIconBounds) throw new Error('Could not measure create-role icon.');
  expect(
    Math.abs(createIconBounds.y + createIconBounds.height / 2 - (createBounds.y + createBounds.height / 2)),
  ).toBeLessThanOrEqual(1);
  for (const buttonName of ['Create role', 'Discard changes', 'Review and save']) {
    await expect(page.getByRole('button', { name: buttonName })).toHaveCSS('align-items', 'center');
    await expect(page.getByRole('button', { name: buttonName })).toHaveCSS('padding-top', '0px');
    await expect(page.getByRole('button', { name: buttonName })).toHaveCSS('padding-bottom', '0px');
  }
  await page.getByRole('button', { name: 'Discard changes' }).click();
  const roleActions = page.getByRole('button', { name: `Actions for ${role.name}` });
  await roleActions.hover();
  const roleActionsTooltip = page.getByRole('tooltip').filter({ hasText: `Actions for ${role.name}` });
  await expect(roleActionsTooltip).toBeVisible();
  // Tooltips render in a portal above the page, so the list no longer clips them; they must stay inside the viewport.
  const roleActionsTooltipBounds = await roleActionsTooltip.boundingBox();
  const viewport = page.viewportSize();
  if (!roleActionsTooltipBounds || !viewport) throw new Error('Could not measure the role action tooltip.');
  expect(roleActionsTooltipBounds.x).toBeGreaterThanOrEqual(0);
  expect(roleActionsTooltipBounds.x + roleActionsTooltipBounds.width).toBeLessThanOrEqual(viewport.width);
  await roleActions.click();
  await page.getByRole('menuitem', { name: 'Delete role' }).click();

  await expect(page.getByRole('heading', { name: 'Delete role?' })).toBeVisible();
  await expect(page.getByText(/This cannot be undone/)).toBeVisible();
  await expect(page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectNoSeriousAccessibilityViolations(page);

  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Delete role?' })).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/roles$/);
  await expect(roleActions).toBeFocused();
});

test('keeps the roles editor usable at a narrow viewport', async ({ page }) => {
  const role = customRole();
  await page.setViewportSize({ width: 390, height: 844 });
  await installApi(page, {
    authenticated: true,
    role,
    user: currentUser(role.permissionGrants.map((grant) => grant.permissionId)),
  });

  await page.goto('/settings/roles');
  await expect(page.getByRole('heading', { name: 'Roles & Permissions' })).toBeVisible();
  await expect(page.locator('.roles-list')).toBeHidden();
  await page.getByRole('button', { name: /Edit View all people for Workshop supervisors/ }).click();
  await expect(page.getByRole('heading', { name: 'View all people' })).toBeVisible();

  const editorBounds = await page.locator('.permission-editor').boundingBox();
  if (!editorBounds) throw new Error('Could not measure the responsive permission editor.');
  expect(editorBounds.x).toBeGreaterThanOrEqual(0);
  expect(editorBounds.x + editorBounds.width).toBeLessThanOrEqual(390);
  await expectNoSeriousAccessibilityViolations(page);
});

test('keeps selected read-only access states legible', async ({ page }) => {
  const role = customRole();
  await installApi(page, {
    authenticated: true,
    role,
    user: currentUser(['roles.read']),
  });

  await page.goto('/settings/roles');
  const activeState = page.locator('.roles-access-control__option--active').first();
  await expect(activeState).toBeVisible();
  await expect(activeState).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Select a permission' })).toBeVisible();

  const [groupBounds, rowBounds, buttonBounds] = await Promise.all([
    page.locator('.roles-matrix__group-row').first().boundingBox(),
    page.locator('.roles-matrix__permission-row').first().boundingBox(),
    page.locator('.roles-access-control__option').first().boundingBox(),
  ]);
  if (!groupBounds || !rowBounds || !buttonBounds) throw new Error('Could not measure permission table rows.');
  expect(Math.abs(groupBounds.height - rowBounds.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(buttonBounds.height - rowBounds.height)).toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: 'View details for View all people' }).click();
  await expect(page.getByRole('heading', { name: 'View all people' })).toBeVisible();
  await expect
    .poll(() => activeState.evaluate((element) => getComputedStyle(element).color))
    .toBe('rgb(255, 255, 255)');
  const contrast = await new AxeBuilder({ page })
    .include('.roles-access-control')
    .withRules(['color-contrast'])
    .analyze();
  expect(contrast.violations).toEqual([]);
});

test('redirects to sign in when an authenticated request reports session expiry', async ({ page }) => {
  const state: ApiState = {
    authenticated: true,
    expirePasswordChange: true,
    user: currentUser(['people.update.self']),
  };
  await installApi(page, state);

  await page.goto('/profile?tab=security');
  await page.getByRole('button', { name: 'Change password' }).click();
  const passwordModal = page.getByRole('dialog', { name: 'Change password' });
  await expect(passwordModal).toBeVisible();
  await passwordModal.getByLabel('Current password').fill('old password value');
  await passwordModal.getByLabel('New password', { exact: true }).fill('correct horse battery staple');
  await passwordModal.getByLabel('Confirm new password').fill('correct horse battery staple');
  await passwordModal.getByRole('button', { name: 'Change password' }).click();

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('groups the settings overview, redirects merged screens and fits a 375 px viewport', async ({ page }) => {
  await installApi(page, {
    authenticated: true,
    user: currentUser(['roles.read', 'oidc.manage', 'scim.manage', 'mail.manage', 'configuration.export']),
  });

  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Access & identity' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Communication & appearance' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lab operations' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Single sign-on/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Pricing/ })).toHaveCount(0);
  await expectNoHorizontalPageOverflow(page);
  await expectNoSeriousAccessibilityViolations(page);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/settings');
  await expect(page.getByRole('link', { name: /Email delivery/ })).toBeVisible();
  await expectNoHorizontalPageOverflow(page);

  await page.goto('/settings/oidc');
  await expect(page).toHaveURL(/\/settings\/single-sign-on\?tab=oidc$/);
  await expect(page.getByRole('tab', { name: 'OpenID Connect', selected: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'SCIM provisioning' })).toBeVisible();
  await expect(page.getByLabel('Breadcrumb').getByRole('link', { name: 'Access & identity' })).toBeVisible();
  await expectNoHorizontalPageOverflow(page);
});

test('pairs a kiosk by its code from the Managed devices tab', async ({ page }) => {
  await installApi(page, {
    authenticated: true,
    user: currentUser(['managed_devices.read', 'managed_devices.manage']),
    deviceTypes: [
      {
        id: deviceTypeId,
        name: 'Entrance tablet',
        description: null,
        version: 1,
        createdAt: '2026-11-09T10:00:00Z',
        updatedAt: '2026-11-09T10:00:00Z',
      },
    ],
    sessionPolicies: [
      {
        id: kioskPolicyId,
        name: 'Kiosk',
        idleTimeoutSeconds: 120,
        absoluteLifetimeSeconds: 900,
        postSessionDestination: 'visitor_terminal',
        isDefault: false,
        rememberedDays: null,
        version: 1,
        createdAt: '2026-11-09T10:00:00Z',
        updatedAt: '2026-11-09T10:00:00Z',
      },
    ],
  });

  await page.goto('/settings/devices-sessions?tab=managed-devices');
  await page.getByRole('button', { name: 'Pair device' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Pairing code').fill('aaaaaa');
  await dialog.getByLabel('Device name').fill('Lobby kiosk');
  await dialog.getByLabel('Device type').selectOption(deviceTypeId);
  await dialog.getByLabel('Session policy').selectOption(kioskPolicyId);
  await expectNoSeriousAccessibilityViolations(page);
  await dialog.getByRole('button', { name: 'Pair device' }).click();
  await expect(dialog.getByText(/This code was not accepted/)).toBeVisible();

  await dialog.getByLabel('Pairing code').fill('k7f-2qx');
  await dialog.getByRole('button', { name: 'Pair device' }).click();
  await expect(page).toHaveURL(new RegExp(`/settings/devices-sessions/devices/${pairedManagedDeviceId}$`));
  await expect(page.getByRole('heading', { name: 'Lobby kiosk' })).toBeVisible();
});
