import type { Account, AccountMutationResult, CurrentUser, PermissionId, Person, Role } from '../api/generated/models';

export const fixturePersonId = '0192f6f8-743e-7c77-a349-cd07c3e8a901';
export const fixtureAccountId = '0192f6f8-743e-7c77-a349-cd07c3e8a902';
export const fixtureRoleId = '0192f6f8-743e-7c77-a349-cd07c3e8a903';
export const otherPersonId = '0192f6f8-743e-7c77-a349-cd07c3e8a904';
export const otherAccountId = '0192f6f8-743e-7c77-a349-cd07c3e8a905';

export function roleFixture(overrides: Partial<Role> = {}): Role {
  return {
    id: fixtureRoleId,
    name: 'Workshop supervisors',
    description: 'Routine workshop access.',
    systemKey: null,
    permissionGrants: [],
    profileImageRequired: false,
    laborordnungMode: 'not_required',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    version: 1,
    ...overrides,
  };
}

export function accountFixture(overrides: Partial<Account> = {}): Account {
  return {
    id: otherAccountId,
    personId: otherPersonId,
    loginEmail: 'grace.login@example.test',
    emailCodeEnabled: false,
    provisioningSource: 'local',
    firstAuthenticatedAt: '2026-01-01T00:00:00Z',
    authIdentities: [
      {
        id: '0192f6f8-743e-7c77-a349-cd07c3e8a906',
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
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    version: 1,
    ...overrides,
  };
}

export function accountMutationFixture(account = accountFixture()): AccountMutationResult {
  return { id: account.id, version: account.version, account };
}

export function personFixture(overrides: Partial<Person> = {}): Person {
  return {
    id: otherPersonId,
    firstName: 'Grace',
    lastName: 'Hopper',
    email: 'grace@example.test',
    phone: null,
    matriculationNumber: 'M-0042',
    roles: [],
    account: null,
    memberSince: '2026-01-01',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    version: 1,
    ...overrides,
  };
}

export function currentUserFixture(permissions: PermissionId[] = [], master = false): CurrentUser {
  const personId = fixturePersonId;
  const accountId = fixtureAccountId;
  return {
    session: {
      idleExpiresAt: '2099-01-01T01:00:00Z',
      absoluteExpiresAt: '2099-01-02T00:00:00Z',
      postSessionDestination: 'login',
      restriction: null,
    },
    person: {
      id: personId,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.test',
      phone: null,
      matriculationNumber: null,
      roles: master ? [{ id: fixtureRoleId, name: 'Master', systemKey: 'master' }] : [],
      account: {
        id: accountId,
        personId,
        loginEmail: 'ada@example.test',
        emailCodeEnabled: false,
        provisioningSource: 'local',
        firstAuthenticatedAt: '2026-01-01T00:00:00Z',
        authIdentities: [
          {
            id: '0192f6f8-743e-7c77-a349-cd07c3e8a907',
            kind: 'password',
            displayIdentifier: 'ada@example.test',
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
      memberSince: '2026-01-01',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
    },
    account: {
      id: accountId,
      personId,
      loginEmail: 'ada@example.test',
      emailCodeEnabled: false,
      provisioningSource: 'local',
      firstAuthenticatedAt: '2026-01-01T00:00:00Z',
      authIdentities: [
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8a908',
          kind: 'password',
          displayIdentifier: 'ada@example.test',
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
    delegablePermissionGrants: permissions.map((permissionId) => ({
      permissionId,
      scope: 'everywhere',
      deviceTypeIds: [],
      minimumAssurance: 'low',
    })),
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

/** A session opened from a mailed link: no permissions, and only the notification settings page. */
export function restrictedUserFixture(): CurrentUser {
  const user = currentUserFixture();
  return { ...user, permissions: [], session: { ...user.session, restriction: 'notification_settings' } };
}
