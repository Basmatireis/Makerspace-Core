import { InlineNotification } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Person } from '../../../api/generated/models';
import {
  getPersonNotificationSettings,
  setPersonNotificationRulePreference,
} from '../../../api/generated/notification-rules/notification-rules';
import { ApiError } from '../../../api/http-client';
import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { ErrorState } from '../../../app/PageState';
import { useNotify } from '../../../app/toasts';
import { NotificationsView } from '../../mynotifications/NotificationsView';
import { peopleKeys } from '../queries';

const personNotificationSettingsKey = (personId: string) =>
  [...peopleKeys.detail(personId), 'notification-settings'] as const;

function personNotificationSettingsOptions(personId: string) {
  return {
    queryKey: personNotificationSettingsKey(personId),
    queryFn: ({ signal }: { signal: AbortSignal }) => getPersonNotificationSettings(personId, { signal }),
  };
}

function failureText(error: unknown): string {
  // The API explains refusals (a required rule, a master's settings, a rule that no longer reaches the person).
  if (error instanceof ApiError && [403, 404, 409, 422].includes(error.status)) return error.message;
  return 'The change was not saved. Check the connection and try again.';
}

/**
 * What reaches a person and what they allow, for staff. Consent answers are the person's own and are only shown; with
 * `notification_settings.manage.all` the channels of each rule can be changed for them. The backend enforces both
 * permissions.
 */
export function PersonNotifications({ person, canManage }: { person: Person; canManage: boolean }) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const query = useQuery(personNotificationSettingsOptions(person.id));
  const preference = useMutation({
    mutationFn: (change: { ruleId: string; name: string; inApp: boolean; email: boolean; push?: boolean }) =>
      setPersonNotificationRulePreference(person.id, change.ruleId, {
        inApp: change.inApp,
        email: change.email,
        push: change.push,
      }),
    onSuccess: (_result, change) => notify({ kind: 'success', title: 'Saved', subtitle: change.name }),
    onError: (error) => notify({ kind: 'error', title: 'Change not saved', subtitle: failureText(error) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: personNotificationSettingsKey(person.id) }),
  });

  if (query.isPending) return <LoadingSkeleton label="Loading notification settings" />;
  if (query.isError)
    return (
      <ErrorState
        title="Unable to load notification settings"
        message="Check the connection and try again."
        onRetry={() => void query.refetch()}
      />
    );
  return (
    <>
      {!query.data.hasAccount && (
        <InlineNotification
          className="person-notice"
          kind="info"
          lowContrast
          hideCloseButton
          title="No account"
          subtitle="Nothing reaches this person without an account. Their consent answers still apply."
        />
      )}
      <NotificationsView
        settings={query.data.settings}
        personName={person.firstName}
        push={person.roles.some((role) => role.systemKey !== 'visitor')}
        onRule={canManage ? (change) => preference.mutate(change) : undefined}
      />
    </>
  );
}
