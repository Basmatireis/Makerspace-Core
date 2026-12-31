import { lazy, Suspense, useState } from 'react';
import { Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { formatDate } from '../../app/dateTime';
import { PageShell } from '../../app/PageShell';
import { membershipOf } from '../attendance/today';
import { useCurrentUser } from '../auth/auth';
import { getPersonDetailAccess } from '../users/detail/personDetailAccess';
import { PersonOverview } from '../users/detail/PersonOverview';
import { PersonPhoto } from '../users/detail/PersonPhoto';
import { personStatusOptions } from '../users/queries';
import { membershipLabel } from '../users/staffing';
import '../users/detail/personPage.scss';

const SecurityTab = lazy(() => import('./SecurityTab').then(({ SecurityTab }) => ({ default: SecurityTab })));
const StatisticsTab = lazy(() => import('./StatisticsTab').then(({ StatisticsTab }) => ({ default: StatisticsTab })));
const MyNotifications = lazy(() =>
  import('../mynotifications/MyNotifications').then(({ MyNotifications }) => ({ default: MyNotifications })),
);

const tabs = [
  { key: 'profile', label: 'Profile' },
  { key: 'statistics', label: 'Statistics' },
  { key: 'security', label: 'Sign-in & security' },
  { key: 'notifications', label: 'Notifications' },
] as const;

/** The signed-in person's own page: the same cards as on a person page, plus their statistics, sign-in and notifications. */
export function ProfilePage() {
  const currentUser = useCurrentUser();
  const { person } = currentUser;
  const [searchParams, setSearchParams] = useSearchParams();
  const [editingPhoto, setEditingPhoto] = useState(false);
  const access = getPersonDetailAccess(currentUser, person, undefined);
  const status = useQuery(personStatusOptions(person.id));
  const membership = membershipOf(person);
  // The sign-in provider sends people back with ?oidc=… after connecting it or signing in again.
  const wanted = searchParams.has('oidc') ? 'security' : searchParams.get('tab');
  const index = Math.max(
    0,
    tabs.findIndex((tab) => tab.key === wanted),
  );
  const name = `${person.firstName} ${person.lastName}`;

  return (
    <Tabs
      selectedIndex={index}
      onChange={({ selectedIndex }) => setSearchParams(selectedIndex === 0 ? {} : { tab: tabs[selectedIndex].key })}
    >
      <PageShell
        title={name}
        media={
          <PersonPhoto person={person} own access={access} editing={editingPhoto} onEditingChange={setEditingPhoto} />
        }
        meta={
          <>
            {membership && <span>{membershipLabel(membership)}</span>}
            <span>Member since {formatDate(person.memberSince)}</span>
          </>
        }
        tabs={
          <TabList aria-label="Your account">
            {tabs.map((tab) => (
              <Tab key={tab.key}>{tab.label}</Tab>
            ))}
          </TabList>
        }
      >
        <TabPanels>
          {tabs.map((tab, position) => (
            <TabPanel key={tab.key} className="person-tab">
              {position === index && (
                <Suspense fallback={<LoadingSkeleton label={`Loading ${tab.label.toLowerCase()}`} />}>
                  {tab.key === 'statistics' ? (
                    <StatisticsTab />
                  ) : tab.key === 'security' ? (
                    <SecurityTab />
                  ) : tab.key === 'notifications' ? (
                    <MyNotifications />
                  ) : (
                    <PersonOverview
                      person={person}
                      own
                      access={access}
                      hasAccount
                      labRules={currentUser.laborordnungStatus}
                      status={status}
                      onAddPicture={() => setEditingPhoto(true)}
                    />
                  )}
                </Suspense>
              )}
            </TabPanel>
          ))}
        </TabPanels>
      </PageShell>
    </Tabs>
  );
}
