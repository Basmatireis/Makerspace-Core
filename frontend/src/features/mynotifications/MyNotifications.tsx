import { useQuery } from '@tanstack/react-query';
import { ErrorState } from '../../app/PageState';
import { catalogQuery } from '../notificationcenter/queries';
import { SettingsLoading } from '../settings/SettingsPageLayout';
import { useChangeConsent, useChangeRulePreference } from './mutations';
import { NotificationsView } from './NotificationsView';
import { AddOwnRuleCard, OwnRulesGroup } from './OwnRules';
import { ownSettingsQuery, ownSubscriptionsQuery } from './queries';

/** What reaches the signed-in person and how, what they allow at all, and their own rules. Changes save at once. */
export function MyNotifications() {
  const settings = useQuery(ownSettingsQuery());
  const subscriptions = useQuery(ownSubscriptionsQuery());
  const catalog = useQuery(catalogQuery());
  const consent = useChangeConsent();
  const preference = useChangeRulePreference();
  const queries = [settings, subscriptions, catalog];

  if (queries.some((query) => query.status === 'error'))
    return (
      <ErrorState
        message="Your notification settings could not be loaded."
        onRetry={() => queries.forEach((query) => void query.refetch())}
      />
    );
  if (!settings.data || !subscriptions.data || !catalog.data)
    return <SettingsLoading label="Loading your notification settings" />;
  return (
    <NotificationsView
      settings={settings.data}
      onConsent={(change) => consent.mutate(change)}
      onRule={(change) => preference.mutate(change)}
      side={<AddOwnRuleCard catalog={catalog.data} />}
    >
      <OwnRulesGroup catalog={catalog.data} rules={subscriptions.data.items} />
    </NotificationsView>
  );
}
