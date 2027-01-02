export type ConfirmKind =
  'delete-person' | 'delete-account' | 'disable-account' | 'reset-password' | 'invite' | 'remove-auth-method' | null;
export type AccountEmailForm = { loginEmail: string };
export type AccountPasswordForm = { loginEmail: string; newPassword: string; confirmPassword: string };
