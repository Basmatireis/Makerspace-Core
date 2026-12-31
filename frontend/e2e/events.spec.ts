import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { defaultPublicBrandingConfiguration } from './branding-fixtures';
import { welcomeTourSeen } from './guide-progress';

const eventId = '0192f6f8-743e-7c77-a349-cd07c3e8c001';
const sessionId = '0192f6f8-743e-7c77-a349-cd07c3e8c002';
const shiftId = '0192f6f8-743e-7c77-a349-cd07c3e8c003';
const openRequirementId = '0192f6f8-743e-7c77-a349-cd07c3e8c004';
const roleRequirementId = '0192f6f8-743e-7c77-a349-cd07c3e8c005';
const taskListId = '0192f6f8-743e-7c77-a349-cd07c3e8c006';
const taskId = '0192f6f8-743e-7c77-a349-cd07c3e8c007';
const assignmentId = '0192f6f8-743e-7c77-a349-cd07c3e8c008';
const personId = '0192f6f8-743e-7c77-a349-cd07c3e8c009';
const accountId = '0192f6f8-743e-7c77-a349-cd07c3e8c010';
const passwordIdentityId = '0192f6f8-743e-7c77-a349-cd07c3e8c011';
const publicId = 'A'.repeat(43);
const timestamp = '2026-10-04T12:00:00Z';

function currentUser(permissions: string[]) {
  const account = {
    id: accountId,
    personId,
    loginEmail: 'ada.login@example.test',
    emailCodeEnabled: false,
    provisioningSource: 'local',
    firstAuthenticatedAt: timestamp,
    authIdentities: [
      {
        id: passwordIdentityId,
        kind: 'password',
        displayIdentifier: 'ada.login@example.test',
        verifiedAt: timestamp,
        disabledAt: null,
        usable: true,
        createdAt: timestamp,
      },
    ],
    status: 'enabled',
    passwordStatus: 'active',
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  return {
    person: {
      id: personId,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.test',
      roles: [],
      account,
      createdAt: timestamp,
      updatedAt: timestamp,
      version: 1,
    },
    account,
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

async function json(route: Route, body: unknown, status = 200) {
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page) {
  for (const width of [320, 390, 414, 768, 1440]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
      .toBeLessThanOrEqual(1);
  }
}

const goLive = (overrides: Record<string, unknown> = {}) => ({
  publicPage: { state: 'live', unmet: [] },
  helperSignup: { state: 'open', opensAt: null, unmet: [] },
  shifts: { accepting: 1, total: 1, notPublic: 0 },
  confirmUnmet: [],
  ...overrides,
});

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: eventId,
    name: 'Autumn exhibition',
    internalDescription: 'Supplier arrival and setup notes.',
    location: 'Main workshop',
    ownerPersonId: personId,
    ownerName: 'Ada Lovelace',
    pinned: false,
    status: 'confirmed',
    publicTitle: 'Open workshop exhibition',
    publicDescription: 'Meet the makers.',
    publicLocation: 'Main workshop',
    publicId,
    isPublic: true,
    publicSignupEnabled: true,
    hasBanner: false,
    closedAt: null,
    rangeStartsAt: '2026-11-02T16:00:00Z',
    rangeEndsAt: '2026-11-02T22:00:00Z',
    taskTotal: 1,
    taskCompleted: 0,
    tasksOverdue: 1,
    filledCount: 1,
    requiredCount: 4,
    openPlaces: 3,
    hasAssignmentHistory: true,
    myShifts: [],
    goLive: goLive(),
    nextDeadline: null,
    nextScheduleAt: '2026-11-02T14:00:00Z',
    version: 4,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

const session = {
  id: sessionId,
  eventId,
  name: 'Exhibition',
  location: 'Hall',
  description: null,
  startsAt: '2026-11-02T16:00:00Z',
  endsAt: '2026-11-02T22:00:00Z',
  isPublic: true,
  status: 'scheduled',
  version: 1,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const requirement = (id: string, name: string, required: number, filled: number, mode = 'anyone') => ({
  id,
  eventId,
  shiftId,
  name,
  description: null,
  requiredCount: required,
  filledCount: filled,
  eligibilityMode: mode,
  eligibleRoleIds: [],
  version: 1,
  createdAt: timestamp,
  updatedAt: timestamp,
});
const shift = {
  id: shiftId,
  eventId,
  sessionId,
  name: 'Setup',
  description: 'Prepare the hall.',
  startsAt: '2026-11-02T14:00:00Z',
  endsAt: '2026-11-02T16:00:00Z',
  signupOpensAt: null,
  signupClosesAt: null,
  isPublic: true,
  eligibleOnly: false,
  status: 'open',
  linkedSessionStatus: 'scheduled',
  requirements: [
    requirement(openRequirementId, 'Helper', 3, 1),
    requirement(roleRequirementId, 'Specialist', 1, 0, 'roles'),
  ],
  version: 2,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const task = {
  id: taskId,
  eventId,
  taskListId,
  title: 'Prepare exhibits',
  description: null,
  status: 'open',
  important: true,
  assigneePersonId: null,
  dueAt: '2026-10-01T12:00:00Z',
  completedAt: null,
  completedByAccountId: null,
  sortOrder: 0,
  version: 1,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const helpers = {
  requiredCount: 4,
  filledCount: 1,
  openPlaces: 3,
  helpers: [
    {
      key: 'p1',
      personId,
      displayName: 'Grace Hopper',
      email: 'grace@example.test',
      sources: ['authenticated_self'],
      conflictOverridden: false,
      shifts: [
        {
          assignmentId,
          shiftId,
          requirementId: openRequirementId,
          shiftName: 'Setup',
          requirementName: 'Helper',
          startsAt: shift.startsAt,
          endsAt: shift.endsAt,
          source: 'authenticated_self',
          conflictOverridden: false,
          version: 1,
        },
      ],
    },
  ],
  unlinkedSignups: [],
  overriddenAssignmentIds: [],
};
const participation = {
  eventId,
  eventName: 'Autumn exhibition',
  eventPinned: false,
  invited: false,
  location: 'Main workshop',
  status: 'confirmed',
  canSignup: true,
  canSeeNames: false,
  myAssignments: [],
  attendance: [],
  sessions: [session],
  shifts: [
    {
      id: shiftId,
      sessionId,
      name: 'Setup',
      description: null,
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      status: 'open',
      isPublic: true,
      linkedSessionStatus: 'scheduled',
      signupOpensAt: null,
      signupClosesAt: null,
      positions: [
        {
          id: openRequirementId,
          name: 'Helper',
          description: null,
          requiredCount: 3,
          filledCount: 1,
          myAssignmentId: null,
          joinable: true,
          reason: null,
          opensAt: null,
          roleNames: [],
          trainingNames: [],
          missingTrainings: [],
          publicSignup: 'none',
          isPublic: false,
          helpers: null,
        },
        {
          id: roleRequirementId,
          name: 'Specialist',
          description: null,
          requiredCount: 1,
          filledCount: 0,
          myAssignmentId: null,
          joinable: false,
          reason: 'roles_only',
          opensAt: null,
          roleNames: ['First aider'],
          trainingNames: [],
          missingTrainings: [],
          publicSignup: 'none',
          isPublic: false,
          helpers: null,
        },
      ],
    },
  ],
};
const publicEvent = {
  publicId,
  title: 'Open workshop exhibition',
  description: 'Meet the makers.',
  location: 'Main workshop',
  status: 'confirmed',
  timeZone: 'Europe/Vienna',
  publicSignupEnabled: true,
  hasBanner: false,
  sessions: [
    {
      id: sessionId,
      name: 'Exhibition',
      location: 'Hall',
      description: 'Public programme.',
      startsAt: session.startsAt,
      endsAt: session.endsAt,
    },
  ],
  shifts: [
    {
      id: shiftId,
      sessionId: null,
      name: 'Setup',
      description: 'Prepare the hall.',
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      requirements: [
        {
          id: openRequirementId,
          name: 'Helper',
          description: null,
          requiredCount: 3,
          filledCount: 1,
          remainingCount: 2,
          availability: 'available',
        },
        {
          id: roleRequirementId,
          name: 'Specialist',
          description: null,
          requiredCount: 1,
          filledCount: 0,
          remainingCount: 1,
          availability: 'authenticated_only',
        },
      ],
    },
  ],
  files: [
    {
      id: '0192f6f8-743e-7c77-a349-cd07c3e8c012',
      originalFilename: 'visitor-guide.pdf',
      description: null,
      contentType: 'application/pdf',
      sizeBytes: 1024,
    },
  ],
};

type Mock = {
  permissions?: string[];
  signedOut?: boolean;
  event?: Record<string, unknown>;
  participation?: Record<string, unknown>;
  onJoin?: () => void;
};

async function mockApi(page: Page, options: Mock = {}) {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    // The header bell polls the unread count on every page.
    if (path === '/api/v1/notifications/unread-count') {
      await json(route, { unreadCount: 0, fresh: [], pinned: [] });
      return;
    }
    if (path === '/api/v1/auth/devices') return json(route, { items: [] });
    if (path === '/api/v1/auth/activity' && method === 'POST')
      return json(route, {
        idleExpiresAt: '2099-01-01T01:00:00Z',
        absoluteExpiresAt: '2099-01-02T00:00:00Z',
        postSessionDestination: 'login',
      });
    if (path === '/api/v1/public/config') return json(route, defaultPublicBrandingConfiguration());
    if (path === '/api/v1/auth/oidc/providers') return json(route, { items: [] });
    if (path === '/api/v1/auth/me')
      return options.signedOut
        ? json(route, { code: 'unauthenticated', message: 'Authentication required', requestId: 'r' }, 401)
        : json(route, currentUser(options.permissions ?? []));
    if (path === '/api/v1/events')
      return json(route, { items: [event(options.event)], page: 1, pageSize: 25, total: 1 });
    if (path === `/api/v1/events/${eventId}`) return json(route, event(options.event));
    if (path === `/api/v1/events/${eventId}/participation`) return json(route, options.participation ?? participation);
    if (path === '/api/v1/event-participation') return json(route, { items: [options.participation ?? participation] });
    if (path === `/api/v1/events/${eventId}/attendance`)
      return json(route, { items: options.participation?.attendance ?? [] });
    if (path === `/api/v1/events/${eventId}/invitations`) return json(route, { items: [] });
    if (path === '/api/v1/event-trainings') return json(route, { items: [] });
    if (path === `/api/v1/public/events/${publicId}/email-codes` && method === 'POST')
      return route.fulfill({ status: 204 });
    if (
      path === `/api/v1/events/${eventId}/shifts/${shiftId}/requirements/${openRequirementId}/join` &&
      method === 'POST'
    ) {
      options.onJoin?.();
      return json(route, { assignmentId, shiftId, requirementId: openRequirementId }, 201);
    }
    if (path === `/api/v1/events/${eventId}/sessions`) return json(route, { items: [session] });
    if (path === `/api/v1/events/${eventId}/shifts`) return json(route, { items: [shift] });
    if (path === `/api/v1/events/${eventId}/helpers`) return json(route, helpers);
    if (path === `/api/v1/events/${eventId}/task-lists`)
      return json(route, {
        items: [
          {
            id: taskListId,
            eventId,
            name: 'Preparation',
            description: null,
            sortOrder: 0,
            version: 1,
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ],
      });
    if (path === `/api/v1/events/${eventId}/tasks`) return json(route, { items: [task] });
    if (path === `/api/v1/events/${eventId}/files`) return json(route, { items: [] });
    if (path === '/api/v1/event-eligibility-roles') return json(route, { items: [] });
    if (path === '/api/v1/event-people') return json(route, { items: [] });
    if (path === `/api/v1/public/events/${publicId}`) return json(route, publicEvent);
    if (path === `/api/v1/events/public/${publicId}/assignments/me`) return json(route, { items: [] });
    if (path === '/api/v1/me/guides') return route.fulfill({ json: welcomeTourSeen });
    throw new Error(`Unexpected API request: ${method} ${path}`);
  });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('lists events for organizers with a detail panel', async ({ page }) => {
  await mockApi(page, { permissions: ['events.read', 'events.manage'] });
  await page.goto('/events');
  await expect(page.getByRole('heading', { name: 'Events' })).toBeVisible();
  const toolbar = page.getByLabel('Events toolbar');
  await expect(toolbar.getByRole('searchbox', { name: 'Search' })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Filters' })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Create event' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Short-staffed/ })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Staffing' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Autumn exhibition' })).toHaveAttribute('href', `/events/${eventId}`);
  await page.getByRole('cell', { name: 'Ada Lovelace' }).click();
  await expect(page.getByRole('link', { name: 'Open event' })).toBeVisible();
  await expectAccessible(page);
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('tab', { name: /Upcoming events/ }).click();
  await expect(page.getByText('No upcoming shifts')).toBeVisible();
  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});

test('walks through the event page tabs at desktop and narrow widths', async ({ page }) => {
  await mockApi(page, { permissions: ['events.read', 'events.manage', 'events.staffing.manage', 'events.assign'] });
  await page.goto(`/events/${eventId}`);
  await expect(page.getByRole('heading', { name: 'Autumn exhibition' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Programme: Exhibition' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: /^Setup,/ })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('listitem', { name: /^Setup,/ }).click();
  await expect(page.getByRole('heading', { name: 'Setup' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Select' }).click();
  await page.getByRole('checkbox', { name: /^Select Setup/ }).check({ force: true });
  await expect(page.getByText('1 selected')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('heading', { name: 'Add to schedule' })).toBeVisible();
  await page.getByRole('tab', { name: 'Shift' }).click();
  await expect(page.getByRole('heading', { name: 'Add to schedule' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('tab', { name: /Tasks/ }).click();
  await expect(page.getByText('Prepare exhibits', { exact: true }).first()).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('tab', { name: 'Properties' }).click();
  await expect(page.getByRole('heading', { name: 'Event', exact: true })).toBeVisible();
  await expect(page.getByLabel('Preview of the public page')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Change banner in the overview' }).click();
  await expect(page.getByRole('radio', { name: 'Automatic' })).toBeChecked();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Schedule' }).click();
  await expect(page.getByRole('listitem', { name: /^Setup,/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});

test('opens the Go live panel with the server checklist', async ({ page }) => {
  await mockApi(page, {
    permissions: ['events.read', 'events.manage'],
    event: {
      status: 'draft',
      isPublic: false,
      ownerPersonId: null,
      ownerName: null,
      goLive: goLive({
        publicPage: { state: 'off', unmet: ['owner_missing'] },
        helperSignup: {
          state: 'off',
          opensAt: null,
          unmet: ['public_page_off', 'signup_disabled', 'event_not_confirmed'],
        },
        confirmUnmet: ['owner_missing'],
      }),
    },
  });
  await page.goto(`/events/${eventId}?tab=properties`);
  await page.getByRole('button', { name: 'Go live' }).click();
  await expect(page.getByRole('heading', { name: 'Go live' })).toBeVisible();
  await expect(page.getByText('An owner is assigned')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Public page' })).toBeDisabled();
  await expectAccessible(page);
});

test('lets a member join a place from the schedule', async ({ page }) => {
  let joined = false;
  await mockApi(page, { permissions: ['events.read', 'events.signup'], onJoin: () => (joined = true) });
  await page.goto(`/events/${eventId}`);
  await expect(page.getByRole('heading', { name: 'Autumn exhibition' })).toBeVisible();
  await expect(page.getByText('Members with role First aider only')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect.poll(() => joined).toBe(true);
  await expectNoHorizontalOverflow(page);
});

test('shows the public page without the app shell and signs a visitor up', async ({ page }) => {
  await mockApi(page, { signedOut: true });
  await page.route(`**/api/v1/public/events/${publicId}/signups`, (route) =>
    json(
      route,
      {
        assignment: {
          id: assignmentId,
          publicId,
          shiftId,
          requirementId: openRequirementId,
          firstName: 'Grace',
          lastName: 'Hopper',
          email: 'grace@example.test',
          source: 'public_signup',
          status: 'active',
          cancelledAt: null,
          version: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
        managementUrl: '/events/signup/manage#token=one-time-secret',
      },
      201,
    ),
  );
  await page.goto(`/events/public/${publicId}`);
  await expect(page.getByRole('heading', { name: 'Open workshop exhibition' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Help us' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open navigation' })).toHaveCount(0);
  await expect(page.getByText('Members only')).toBeVisible();
  await expectAccessible(page);
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Sign up' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('First name').fill('Grace');
  await dialog.getByLabel('Last name').fill('Hopper');
  await dialog.getByLabel('E-mail').fill('grace@example.test');
  await dialog.getByRole('button', { name: 'Send code' }).click();
  await dialog.getByLabel('Code from the e-mail').fill('123456');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Confirm signup' }).click();
  await expect(dialog.getByLabel('One-time management link')).toHaveValue(/#token=one-time-secret$/);
  await expectAccessible(page);
});

test('shows who is invited before the invitations are sent', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await mockApi(page, { permissions: ['events.read', 'events.manage', 'events.staffing.manage', 'events.signup'] });
  const attendanceId = '0192f6f8-743e-7c77-a349-cd07c3e8b0aa';
  await page.route(`**/api/v1/events/${eventId}/attendance`, (route) =>
    json(route, {
      items: [
        {
          id: attendanceId,
          eventId,
          sessionId: null,
          shiftId: null,
          capacity: null,
          eligibilityMode: 'anyone',
          roles: [],
          trainings: [],
          publicSignup: 'none',
          isPublic: false,
          attendeeCount: 0,
          myAttendeeId: null,
          missingRoles: false,
          missingTrainings: [],
          invitation: null,
          attendees: null,
          version: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    }),
  );
  await page.route('**/api/v1/event-eligibility-roles', (route) =>
    json(route, { items: [{ id: '0192f6f8-743e-7c77-a349-cd07c3e8b0ab', name: 'Supervisor' }] }),
  );
  await page.route(`**/api/v1/events/${eventId}/invitations/preview`, (route) =>
    json(route, {
      people: Array.from({ length: 24 }, (_, index) => ({
        personId: `0192f6f8-743e-7c77-a349-cd07c3e8b1${String(index).padStart(2, '0')}`,
        firstName: ['Jo', 'Kim', 'Lee', 'Alexandra'][index % 4],
        lastName: ['Avery', 'Berger', 'Csizmadia', 'Dorn', 'Eder', 'Fuchs'][Math.floor(index / 4)],
        email: `person.${index}@makerspace.example.test`,
      })),
      alreadyInvited: 3,
      withoutAccess: 1,
    }),
  );
  await page.goto(`/events/${eventId}?tab=invitations`);
  await page.getByRole('button', { name: 'Invite people' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Pick roles or people to see who is invited.')).toBeVisible();
  const before = await dialog.locator('.cds--modal-container').or(dialog).first().boundingBox();
  await dialog.getByRole('combobox', { name: /Roles/ }).click();
  await dialog.getByRole('option', { name: 'Supervisor' }).click();
  await dialog.getByRole('heading', { name: 'Invite people' }).click();
  const count = dialog.getByRole('button', { name: '24 people will be invited' });
  await expect(count).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Send invitations' })).toBeEnabled();
  // Picking a role must not make the dialog jump.
  const after = await dialog.locator('.cds--modal-container').or(dialog).first().boundingBox();
  expect(Math.abs(after!.height - before!.height)).toBeLessThanOrEqual(1);
  await count.click();
  const recipients = dialog.getByRole('list', { name: 'Recipients' });
  await recipients.getByText('Kim Avery').click();
  await expect(dialog.getByRole('button', { name: '23 of 24 people will be invited' })).toBeVisible();
  expect(await recipients.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expectAccessible(page);
});

test('captures desktop and narrow screenshots for review', async ({ page }) => {
  test.skip(!process.env.EVENT_SCREENSHOTS, 'only for manual visual review');
  test.setTimeout(180_000);
  await mockApi(page, {
    permissions: ['events.read', 'events.manage', 'events.staffing.manage', 'events.assign', 'events.signup'],
  });
  // Sample invitations to the whole event, one per answer, for the Invitations tab.
  const attendanceId = '0192f6f8-743e-7c77-a349-cd07c3e8b0aa';
  await page.route(`**/api/v1/events/${eventId}/attendance`, (route) =>
    json(route, {
      items: [
        {
          id: attendanceId,
          eventId,
          sessionId: null,
          shiftId: null,
          capacity: null,
          eligibilityMode: 'anyone',
          roles: [],
          trainings: [],
          publicSignup: 'none',
          isPublic: false,
          attendeeCount: 1,
          myAttendeeId: null,
          missingRoles: false,
          missingTrainings: [],
          invitation: null,
          attendees: null,
          version: 1,
          createdAt: '2026-10-04T12:00:00Z',
          updatedAt: '2026-10-04T12:00:00Z',
        },
      ],
    }),
  );
  await page.route(`**/api/v1/events/${eventId}/invitations`, (route) =>
    json(route, {
      items: (
        [
          ['Jo', 'accepted'],
          ['Kim', 'declined'],
          ['Lee', 'pending'],
        ] as const
      ).map(([firstName, response], index) => ({
        id: `0192f6f8-743e-7c77-a349-cd07c3e8b0b${index}`,
        attendanceId,
        personId: `0192f6f8-743e-7c77-a349-cd07c3e8b0c${index}`,
        firstName,
        lastName: 'Avery',
        roleId: null,
        roleName: index ? 'Supervisor' : null,
        response,
        respondedAt: response === 'pending' ? null : '2026-10-05T12:00:00Z',
        createdAt: '2026-10-04T12:00:00Z',
      })),
    }),
  );
  for (const [name, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 375, 812],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const [label, url] of [
      ['list', '/events'],
      ['schedule', `/events/${eventId}`],
      ['tasks', `/events/${eventId}?tab=tasks`],
      ['invitations', `/events/${eventId}?tab=invitations`],
      ['properties', `/events/${eventId}?tab=properties`],
      ['public', `/events/public/${publicId}`],
    ]) {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `${process.env.EVENT_SCREENSHOTS}/${name}-${label}.png`, fullPage: true });
    }
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`shows Register and Join alike and readable in ${colorScheme} mode`, async ({ page }, testInfo) => {
    // Several page loads with accessibility checks: close to the default 30 seconds even on a fast CI runner.
    test.setTimeout(90_000);
    await page.clock.setFixedTime('2026-10-01T10:00:00Z');
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const registration = (id: string, overrides: Record<string, unknown> = {}) => ({
      id,
      eventId,
      sessionId: null,
      shiftId: null,
      capacity: 12,
      eligibilityMode: 'anyone',
      roles: [],
      trainings: [],
      publicSignup: 'none',
      isPublic: false,
      attendeeCount: 3,
      myAttendeeId: null,
      missingRoles: false,
      missingTrainings: [],
      invitation: null,
      attendees: null,
      version: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
      ...overrides,
    });
    await mockApi(page, {
      permissions: ['events.read', 'events.signup'],
      participation: {
        ...participation,
        attendance: [
          registration('0192f6f8-743e-7c77-a349-cd07c3e8c020'),
          registration('0192f6f8-743e-7c77-a349-cd07c3e8c021', { sessionId, myAttendeeId: personId }),
        ],
      },
    });
    await page.goto('/events');
    const register = page.getByRole('button', { name: 'Register' });
    const join = page.getByRole('button', { name: 'Join' }).first();
    await expect(register).toBeVisible();
    await expect(join).toBeVisible();
    const look = (button: typeof join) =>
      button.evaluate((element) => {
        const { color, borderColor, backgroundColor, textAlign } = getComputedStyle(element);
        const { right, width } = element.getBoundingClientRect();
        return { color, borderColor, backgroundColor, textAlign, right, width };
      });
    expect(await look(register)).toEqual(await look(join));
    await expectAccessible(page);
    await page.screenshot({ path: testInfo.outputPath(`events-${colorScheme}.png`) });
    await register.hover();
    await expectAccessible(page);
    await page.screenshot({ path: testInfo.outputPath(`events-${colorScheme}-hover.png`) });

    await page.goto(`/events/${eventId}`);
    await expect(register).toBeVisible();
    await expect(join).toBeVisible();
    expect(await look(register)).toEqual(await look(join));
    await expectAccessible(page);
    await page.screenshot({ path: testInfo.outputPath(`schedule-${colorScheme}.png`), fullPage: true });

    await page.goto('/events');
    await expect(register).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(register).toBeVisible();
    await expectAccessible(page);
    await page.screenshot({ path: testInfo.outputPath(`events-${colorScheme}-narrow.png`), fullPage: true });
  });
}

test('answers an invitation from the notification and from its link', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.clock.setFixedTime('2026-10-01T10:00:00Z');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const attendanceId = '0192f6f8-743e-7c77-a349-cd07c3e8c030';
  const invited = {
    id: attendanceId,
    eventId,
    sessionId,
    shiftId: null,
    capacity: null,
    eligibilityMode: 'anyone',
    roles: [],
    trainings: [],
    publicSignup: 'none',
    isPublic: false,
    attendeeCount: 0,
    myAttendeeId: null as string | null,
    missingRoles: false,
    missingTrainings: [],
    invitation: 'pending',
    attendees: null,
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await mockApi(page, {
    permissions: ['events.read', 'events.signup'],
    participation: { ...participation, invited: true, attendance: [invited] },
  });
  await page.route('**/api/v1/notifications?**', (route) =>
    json(route, {
      items: [
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8c031',
          kind: 'rule',
          level: 'info',
          title: 'Invitation: Autumn exhibition',
          body: 'Hannah Fischer invited you to Autumn exhibition.',
          link: `/events/${eventId}?invitation=${attendanceId}`,
          createdAt: '2026-10-01T09:58:00Z',
          readAt: null,
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
      unreadCount: 1,
    }),
  );
  await page.route('**/api/v1/notifications/*/read', (route) => route.fulfill({ status: 204 }));
  await page.route(`**/api/v1/events/${eventId}/attendance/${attendanceId}/register`, (route) => {
    invited.invitation = 'accepted';
    invited.myAttendeeId = personId;
    invited.attendeeCount = 1;
    return json(route, {}, 201);
  });

  // Wide enough for the details beside the schedule.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/events');
  await page.getByRole('button', { name: 'Open notifications' }).click();
  const panel = page.getByRole('region', { name: 'Notifications' });
  await expect(panel.getByRole('button', { name: 'Accept' })).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({ path: testInfo.outputPath('notification.png') });

  await panel.getByRole('button', { name: /New Invitation: Autumn exhibition/ }).click();
  const banner = page.getByRole('region', { name: 'Your invitations' });
  await expect(banner.getByRole('heading', { name: "You're invited: Exhibition" })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Programme: Exhibition' })).toHaveAttribute('aria-current', 'true');
  await expectAccessible(page);
  await page.screenshot({ path: testInfo.outputPath('event.png') });

  // The way from the e-mail, on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/events/${eventId}?invitation=${attendanceId}`);
  await expect(banner.getByRole('button', { name: 'Accept' })).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({ path: testInfo.outputPath('event-narrow.png') });
  await banner.getByRole('button', { name: 'Accept' }).click();
  await expect(banner.getByText("You're coming")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('event-accepted-narrow.png') });
});
