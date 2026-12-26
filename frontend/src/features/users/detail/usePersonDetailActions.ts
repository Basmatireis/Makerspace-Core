import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import {
  createPersonAccount,
  deleteAccount,
  disableAccount,
  enableAccount,
  issueAccountInvitation,
  issueAccountPasswordReset,
  removeAccountAuthIdentity,
  enableAccountEmailCode,
  disableAccountEmailCode,
  sendAccountEmailCode,
  setAccountPassword,
  updateAccountLoginEmail,
} from '../../../api/generated/accounts/accounts';
import type { AccountSummary, AuthIdentitySummary, Person, Role } from '../../../api/generated/models';
import { apiErrorCode } from '../../../api/http-client';
import { assignPersonRole, deletePerson, removePersonRole } from '../../../api/generated/people/people';
import { useSecretMutation } from '../../../api/use-secret-mutation';
import { formatDateTime } from '../../../app/dateTime';
import { useNotify } from '../../../app/toasts';
import { useLatestCallback } from '../../../app/useLatestCallback';
import { authQueryKey, useCurrentUser } from '../../auth/auth';
import { canManageRoleMembership } from '../../auth/permissions';
import { fullRoleCatalogOptions } from '../../roles/queries';
import { deletionFailureReasons } from '../deletionErrors';
import { peopleKeys, refreshPersonData } from '../queries';
import type { getPersonDetailAccess } from './personDetailAccess';
import type { AccountEmailForm, AccountPasswordForm, ConfirmKind } from './types';

/** Supervisor, trainee or visitor: everybody has exactly one of these, so it is changed and never removed. */
export const isMembershipRole = (role: { systemKey?: string | null }) =>
  role.systemKey === 'supervisor' || role.systemKey === 'trainee' || role.systemKey === 'visitor';

/** Dialog state, forms and mutations of the person detail page. */
export function usePersonDetailActions({
  person,
  account,
  access,
}: {
  person: Person;
  account: AccountSummary | undefined;
  access: ReturnType<typeof getPersonDetailAccess>;
}) {
  const currentUser = useCurrentUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { passwordIdentity, canReadRoles } = access;
  const notify = useNotify();
  const [loginEmailModalOpen, setLoginEmailModalOpen] = useState(false);
  /** Which roles the role dialog offers: the membership to change to, or one more role. */
  const [roleChoice, setRoleChoice] = useState<'membership' | 'role' | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>(null);
  const [authIdentityToRemove, setAuthIdentityToRemove] = useState<AuthIdentitySummary | null>(null);
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const [roleToRemove, setRoleToRemove] = useState<Person['roles'][number] | null>(null);
  const [resetExpiresAt, setResetExpiresAt] = useState<string | null>(null);
  const [manualSetupUrl, setManualSetupUrl] = useState<string | null>(null);
  const [resetPending, setResetPending] = useState(false);
  const [resetFailed, setResetFailed] = useState(false);

  const clearResetIssue = () => {
    setResetExpiresAt(null);
    setManualSetupUrl(null);
  };

  // The person's email doubles as the default login email of a new account.
  const accountCreateForm = useForm<AccountEmailForm>({ defaultValues: { loginEmail: person.email ?? '' } });
  const accountEmailForm = useForm<AccountEmailForm>({
    defaultValues: { loginEmail: passwordIdentity?.displayIdentifier ?? person.email ?? '' },
  });
  const accountPasswordForm = useForm<AccountPasswordForm>({
    defaultValues: { loginEmail: person.email ?? '', newPassword: '', confirmPassword: '' },
  });

  useEffect(() => {
    accountEmailForm.reset({ loginEmail: passwordIdentity?.displayIdentifier ?? person.email ?? '' });
  }, [passwordIdentity?.displayIdentifier, person.email, accountEmailForm]);

  const refresh = async () => {
    await refreshPersonData(queryClient, person.id);
  };
  const createAccountMutation = useMutation({
    mutationFn: ({ loginEmail }: AccountEmailForm) => {
      const normalizedLoginEmail = loginEmail.trim();
      return createPersonAccount(person.id, {
        loginEmail: normalizedLoginEmail,
        expectedVersion: person.version,
      });
    },
    onSuccess: async () => {
      setCreateAccountOpen(false);
      await refresh();
    },
  });
  const emailMutation = useMutation({
    mutationFn: ({ loginEmail }: AccountEmailForm) =>
      updateAccountLoginEmail(account!.id, { loginEmail: loginEmail.trim(), expectedVersion: account!.version }),
    onSuccess: async () => {
      setLoginEmailModalOpen(false);
      await refresh();
    },
  });
  const emailCodeMutation = useMutation({
    mutationFn: (enable: boolean) =>
      enable
        ? enableAccountEmailCode(account!.id, { expectedVersion: account!.version })
        : disableAccountEmailCode(account!.id, { expectedVersion: account!.version }),
    onSuccess: () => refresh(),
  });
  // Not part of mutationError: its outcome (sent, failed, rate limited) is reported on its own.
  const sendEmailCodeMutation = useMutation({
    mutationFn: () => sendAccountEmailCode(account!.id),
    onSuccess: ({ delivery, address }) =>
      notify(
        delivery === 'sent'
          ? { kind: 'success', title: 'Code sent', subtitle: `Sign-in code sent to ${address ?? 'the login email'}` }
          : {
              kind: 'error',
              title: 'Code not delivered',
              subtitle: 'The mail could not be sent. Check the mail settings and try again.',
            },
      ),
    onError: (error) => notify({ kind: 'error', title: 'Code not sent', subtitle: sendCodeProblem(error) }),
  });
  const passwordMutation = useSecretMutation(
    async ({ loginEmail, newPassword }: AccountPasswordForm) => {
      let version = account!.version;
      if (!passwordIdentity) {
        // A password identity needs a login email: set it first, then continue with the new account version.
        version = (
          await updateAccountLoginEmail(account!.id, { loginEmail: loginEmail.trim(), expectedVersion: version })
        ).version;
      }
      return setAccountPassword(account!.id, { newPassword, expectedVersion: version });
    },
    {
      onSuccess: async () => {
        accountPasswordForm.reset({ loginEmail: person.email ?? '', newPassword: '', confirmPassword: '' });
        clearResetIssue();
        setPasswordModalOpen(false);
        await refresh();
      },
    },
  );
  const enableMutation = useMutation({
    mutationFn: () => enableAccount(account!.id, { expectedVersion: account!.version }),
    onSuccess: refresh,
  });
  const disableMutation = useMutation({
    mutationFn: () => disableAccount(account!.id, { expectedVersion: account!.version }),
    onSuccess: async () => {
      setConfirmKind(null);
      await refresh();
    },
  });
  const deleteAccountMutation = useMutation({
    mutationFn: () => deleteAccount(account!.id, { expectedVersion: account!.version }),
    onSuccess: async () => {
      setConfirmKind(null);
      clearResetIssue();
      queryClient.removeQueries({ queryKey: ['accounts', 'detail', account!.id] });
      await refresh();
    },
  });
  const removeAuthIdentityMutation = useMutation({
    mutationFn: (identity: AuthIdentitySummary) =>
      removeAccountAuthIdentity(account!.id, identity.id, { expectedVersion: account!.version }),
    onSuccess: async () => {
      setConfirmKind(null);
      setAuthIdentityToRemove(null);
      await refresh();
      if (account?.id === currentUser.account.id) {
        await queryClient.invalidateQueries({ queryKey: authQueryKey });
      }
    },
  });
  const deletePersonMutation = useMutation({
    mutationFn: () => deletePerson(person.id, { expectedVersion: person.version }),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: peopleKeys.detail(person.id) });
      await queryClient.invalidateQueries({ queryKey: peopleKeys.lists() });
      void navigate('/people', { replace: true });
    },
  });
  const roleMutation = useMutation({
    mutationFn: ({ roleId, remove }: { roleId: string; remove: boolean }) =>
      remove
        ? removePersonRole(person.id, roleId, { expectedVersion: person.version })
        : assignPersonRole(person.id, roleId, { expectedVersion: person.version }),
    onSuccess: async () => {
      setSelectedRole(null);
      setRoleToRemove(null);
      setRoleChoice(null);
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: authQueryKey })]);
    },
  });

  const rolesQuery = useQuery({ ...fullRoleCatalogOptions, enabled: canReadRoles });
  const rolesById = new Map((rolesQuery.data ?? []).map((role) => [role.id, role]));
  const assignedRoleIds = new Set(person.roles.map((role) => role.id));
  const assignableRoles = (rolesQuery.data ?? []).filter(
    (role) =>
      !assignedRoleIds.has(role.id) &&
      canManageRoleMembership(currentUser, role) &&
      isMembershipRole(role) === (roleChoice === 'membership'),
  );

  const submitCreateAccount = accountCreateForm.handleSubmit(async (values) => {
    try {
      await createAccountMutation.mutateAsync(values);
    } catch {
      /* rendered in modal */
    }
  });
  const submitEmail = accountEmailForm.handleSubmit(async (values) => {
    try {
      await emailMutation.mutateAsync(values);
    } catch {
      /* rendered below */
    }
  });
  const submitPassword = accountPasswordForm.handleSubmit(async (values) => {
    try {
      await passwordMutation.mutateAsync(values);
    } catch {
      /* rendered in modal */
    }
  });

  // The link itself is only shown when mail is not set up; otherwise it went to the login email.
  const reportIssue = ({ expiresAt, setupUrl }: { expiresAt: string; setupUrl?: string | null }) => {
    setResetExpiresAt(expiresAt);
    setManualSetupUrl(setupUrl ?? null);
    if (!setupUrl)
      notify({
        kind: 'success',
        title: 'Message sent',
        subtitle: `The one-time link was sent by email. It expires ${formatDateTime(expiresAt)}.`,
      });
  };
  const confirmAction = async () => {
    try {
      if (confirmKind === 'delete-person') await deletePersonMutation.mutateAsync();
      if (confirmKind === 'delete-account') await deleteAccountMutation.mutateAsync();
      if (confirmKind === 'disable-account') await disableMutation.mutateAsync();
      if (confirmKind === 'remove-auth-method' && authIdentityToRemove) {
        await removeAuthIdentityMutation.mutateAsync(authIdentityToRemove);
      }
      if (confirmKind === 'reset-password' && account) {
        setResetPending(true);
        setResetFailed(false);
        const issue = await issueAccountPasswordReset(account.id, { expectedVersion: account.version });
        setConfirmKind(null);
        reportIssue(issue);
        if (issue.account) {
          queryClient.setQueryData(['accounts', 'detail', issue.account.id], issue.account);
        }
        await refresh();
      }
      if (confirmKind === 'invite' && account) {
        setResetPending(true);
        setResetFailed(false);
        const issue = await issueAccountInvitation(account.id, { expectedVersion: account.version });
        setConfirmKind(null);
        reportIssue(issue);
        if (issue.account) {
          queryClient.setQueryData(['accounts', 'detail', issue.account.id], issue.account);
        }
        await refresh();
      }
    } catch {
      if (confirmKind === 'reset-password' || confirmKind === 'invite') setResetFailed(true);
    } finally {
      setResetPending(false);
    }
  };

  const confirmation = {
    'delete-person': [
      'Delete person permanently?',
      'This permanently deletes the person and, if present, their account, authentication methods, and role assignments. Operational links are detached and assignment identity data is scrubbed. Existing order customer and external-invoice recipient snapshots remain as financial records. This cannot be undone.',
      'Delete person',
    ],
    'delete-account': [
      'Delete account permanently?',
      'The login account, authentication methods, and sessions are permanently removed. The person record and assigned roles remain.',
      'Delete account',
    ],
    'disable-account': [
      'Block this account?',
      'They are signed out and cannot sign in until you unblock the account. The person, their roles and their ways to sign in stay.',
      'Block account',
    ],
    'reset-password': [
      'Send a password reset code?',
      'A one-time code will be emailed. The current password remains active until the recipient completes the reset.',
      'Send reset code',
    ],
    invite: [
      'Send an account invitation?',
      'A one-time setup code will be emailed. Completing it verifies the email, sets the password, and enables an account that was not explicitly disabled.',
      'Send invitation',
    ],
  } as const;
  const selectedConfirmation =
    confirmKind === 'remove-auth-method'
      ? authIdentityToRemove
        ? ([
            `Remove ${authenticationMethodName(authIdentityToRemove.kind)}?`,
            'They can no longer sign in this way and are signed out everywhere. The account itself stays.',
            'Remove',
          ] as const)
        : null
      : confirmKind
        ? confirmation[confirmKind]
        : null;
  const confirmationPending =
    resetPending ||
    deletePersonMutation.isPending ||
    deleteAccountMutation.isPending ||
    disableMutation.isPending ||
    removeAuthIdentityMutation.isPending;
  const closeConfirmation = useLatestCallback(() => {
    if (!confirmationPending) {
      setConfirmKind(null);
      setAuthIdentityToRemove(null);
      removeAuthIdentityMutation.reset();
    }
    return false;
  });
  const confirmationErrors: string[] =
    confirmKind === 'delete-person' && deletePersonMutation.isError
      ? deletionFailureReasons(deletePersonMutation.error, 'person')
      : confirmKind === 'delete-account' && deleteAccountMutation.isError
        ? deletionFailureReasons(deleteAccountMutation.error, 'account')
        : confirmKind === 'disable-account' && disableMutation.isError
          ? ['The account may have changed or cannot be blocked. Reload and try again.']
          : [];
  const mutationError =
    createAccountMutation.isError ||
    emailMutation.isError ||
    emailCodeMutation.isError ||
    passwordMutation.isError ||
    enableMutation.isError ||
    disableMutation.isError ||
    deleteAccountMutation.isError ||
    removeAuthIdentityMutation.isError ||
    deletePersonMutation.isError ||
    roleMutation.isError ||
    resetFailed;

  return {
    loginEmailModalOpen,
    setLoginEmailModalOpen,
    roleChoice,
    setRoleChoice,
    passwordModalOpen,
    setPasswordModalOpen,
    createAccountOpen,
    setCreateAccountOpen,
    confirmKind,
    setConfirmKind,
    authIdentityToRemove,
    setAuthIdentityToRemove,
    selectedRole,
    setSelectedRole,
    roleToRemove,
    setRoleToRemove,
    resetExpiresAt,
    manualSetupUrl,
    resetFailed,
    clearResetIssue,
    accountCreateForm,
    accountEmailForm,
    accountPasswordForm,
    createAccountMutation,
    emailMutation,
    emailCodeMutation,
    sendEmailCodeMutation,
    passwordMutation,
    enableMutation,
    removeAuthIdentityMutation,
    roleMutation,
    rolesQuery,
    rolesById,
    assignableRoles,
    submitCreateAccount,
    submitEmail,
    submitPassword,
    confirmAction,
    selectedConfirmation,
    confirmationPending,
    closeConfirmation,
    confirmationErrors,
    mutationError,
  };
}

export type PersonDetailActions = ReturnType<typeof usePersonDetailActions>;

function authenticationMethodName(kind: AuthIdentitySummary['kind']) {
  return kind === 'password' ? 'the password' : 'the single sign-on connection';
}

function sendCodeProblem(error: unknown): string {
  switch (apiErrorCode(error)) {
    case 'email_code_rate_limited':
      return 'Five codes were already requested for this address. Try again in 15 minutes.';
    case 'email_code_not_enabled':
      return 'Sign-in with an emailed code is off for this account.';
    case 'email_code_unavailable':
      return 'The account is blocked, must reset its password or has used up its codes.';
    case 'login_email_required':
      return 'The account needs a login email first.';
    default:
      return 'The code could not be sent. Reload the person and try again.';
  }
}
