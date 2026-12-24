import { Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { WithPublicFooter } from '../features/branding/PublicFooter';
import { PermissionRoute, ProtectedRoute, useCurrentUser } from '../features/auth/auth';
import { canAccessSettings } from '../features/auth/permissions';
import { AppShell } from './AppShell';
import { ColorSchemeRoot } from './colorScheme';
import { NotFoundPage } from './NotFoundPage';
import { FullPageLoading } from './PageState';
import { machineLogbookPaths } from '../features/machinelogbook/shared/paths';
import { DeviceBridgeProvider } from '../features/kiosk/DeviceBridgeProvider';
import {
  AboutPage,
  LoginPage,
  ActivityPage,
  AttendancePage,
  BrandingLegalSettingsPage,
  DashboardPage,
  EmailVerificationPage,
  EventCreatePage,
  EventDetailPage,
  EventSignupManagementPage,
  EventRegistrationManagementPage,
  EventsPage,
  ExternalInvoiceRedirect,
  FilamentSpoolDetailPage,
  HelpArticlePage,
  HelpPage,
  InventoryPage,
  InvitationPage,
  InvoicingSettingsPage,
  PdfTemplatesPage,
  JobDetailPage,
  JobsPage,
  LaborordnungPage,
  LabRulesConfirmPage,
  LegalPage,
  LocalServicesPage,
  ConfigurationTransferPage,
  MachineDetailPage,
  MachineLogbookLayout,
  MachinesPage,
  MailSettingsPage,
  CategoryRetentionPage,
  SubjectRequestPage,
  PrivacyPage,
  MaterialDetailPage,
  OpenDayBreaksRedirect,
  OpenDayPeriodPage,
  OpenDayRedirect,
  OpenDaysPage,
  OrderDetailPage,
  OrdersPage,
  OrganizationDetailPage,
  OrganizationsPage,
  PrintPage,
  PaymentDetailPage,
  PaymentsPage,
  PricingPage,
  ProfilePage,
  PublicEventPage,
  NotificationCenterPage,
  NotificationSettingsPage,
  MyNotificationsPage,
  SubscriptionPage,
  PublicSurveyPage,
  PhoneUploadPage,
  ReceiptPage,
  ResetPasswordPage,
  RolesPage,
  RecycleBinPage,
  RunDetailPage,
  TrainingsSettingsPage,
  WorkingGroupsPage,
  WorkingGroupTasksPage,
  ProjectPage,
  ProjectsPage,
  PurchasesPage,
  BudgetPage,
  WorkingGroupsSettingsPage,
  SettingsPage,
  SingleSignOnPage,
  DevicesSessionsPage,
  SignageAnnouncementsPage,
  SignageContentPage,
  SignageDisplayDetailPage,
  SignageGroupDetailPage,
  SignageDisplaysPage,
  SignageMediaPage,
  SignageSceneEditorPage,
  SignageWebEmbedDetailPage,
  SignageWebEmbedsPage,
  WebsiteConnectionPage,
  WebsiteDeviceEditorPage,
  WebsiteDevicesPage,
  WebsiteImagesPage,
  WebsiteMaterialPage,
  WebsiteNoticesPage,
  WebsitePostEditorPage,
  WebsitePostsPage,
  StatisticsPage,
  SupervisorStaffingPage,
  SurveyAdminPage,
  UserCreatePage,
  UserDetailPage,
  UsersPage,
  VisitorKioskPage,
  MessagesPage,
  PeopleMergePage,
} from './routes';
import { IdRedirect, LegacyRedirect, OpenDayScheduleRedirect } from './routeRedirects';

function ProtectedApp() {
  return (
    <ColorSchemeRoot>
      <ProtectedRoute>
        <AppShell />
      </ProtectedRoute>
    </ColorSchemeRoot>
  );
}

function SettingsRoute() {
  const currentUser = useCurrentUser();
  return canAccessSettings(currentUser) ? <SettingsPage /> : <Navigate to="/dashboard" replace />;
}

export function App() {
  return (
    <DeviceBridgeProvider>
      <Suspense fallback={<FullPageLoading label="Loading page" />}>
        <Routes>
          <Route
            path="/login"
            element={
              <ColorSchemeRoot>
                <LoginPage />
              </ColorSchemeRoot>
            }
          />
          <Route
            path="/reset-password"
            element={
              <ColorSchemeRoot>
                <ResetPasswordPage />
              </ColorSchemeRoot>
            }
          />
          <Route
            path="/complete-invitation"
            element={
              <ColorSchemeRoot>
                <InvitationPage />
              </ColorSchemeRoot>
            }
          />
          <Route
            path="/verify-email"
            element={
              <ColorSchemeRoot>
                <EmailVerificationPage />
              </ColorSchemeRoot>
            }
          />
          <Route path="/kiosk" element={<VisitorKioskPage />} />
          {/* Devices registered before the rename still open the old path. */}
          <Route path="/terminal" element={<Navigate to="/kiosk" replace />} />
          <Route
            path="/survey/*"
            element={
              <WithPublicFooter>
                <PublicSurveyPage />
              </WithPublicFooter>
            }
          />
          {/* Opened by scanning the kiosk's upload code on a phone; the token in the path is the only credential. */}
          <Route path="/u/:token" element={<PhoneUploadPage />} />
          <Route path="/legal/imprint" element={<LegalPage kind="imprint" />} />
          <Route path="/legal/privacy" element={<LegalPage kind="privacy" />} />
          <Route path="/legal-and-privacy" element={<Navigate to="/legal/imprint" replace />} />
          <Route
            path="/events/public/:publicId"
            element={
              <WithPublicFooter>
                <PublicEventPage />
              </WithPublicFooter>
            }
          />
          <Route
            path="/events/registration/manage"
            element={
              <WithPublicFooter>
                <EventRegistrationManagementPage />
              </WithPublicFooter>
            }
          />
          <Route
            path="/events/signup/manage"
            element={
              <WithPublicFooter>
                <EventSignupManagementPage />
              </WithPublicFooter>
            }
          />
          {/* Opened from the "New Lab Rules" notification and e-mail: needs a session but not the application shell. */}
          <Route
            path="/lab-rules/confirm"
            element={
              <ColorSchemeRoot>
                <ProtectedRoute>
                  <WithPublicFooter>
                    <LabRulesConfirmPage />
                  </WithPublicFooter>
                </ProtectedRoute>
              </ColorSchemeRoot>
            }
          />
          {/* Opened from the "timelapse ready" notification and e-mail: needs a session but not the application shell. */}
          <Route
            path="/prints/:runId"
            element={
              <ColorSchemeRoot>
                <ProtectedRoute>
                  <WithPublicFooter>
                    <PrintPage />
                  </WithPublicFooter>
                </ProtectedRoute>
              </ColorSchemeRoot>
            }
          />
          {/* Linked from every mail. The only page a restricted session (a visitor with a mailed code) may open. */}
          <Route
            path="/notification-settings"
            element={
              <ColorSchemeRoot>
                <ProtectedRoute allowRestricted>
                  <WithPublicFooter>
                    <NotificationSettingsPage />
                  </WithPublicFooter>
                </ProtectedRoute>
              </ColorSchemeRoot>
            }
          />
          <Route element={<ProtectedApp />}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="profile/notifications" element={<MyNotificationsPage />} />
            <Route path="profile/notifications/subscriptions/new" element={<SubscriptionPage />} />
            <Route path="profile/notifications/subscriptions/:subscriptionId" element={<SubscriptionPage />} />
            <Route
              path="attendance"
              element={
                <PermissionRoute anyOf={['attendance.read', 'attendance.assist', 'attendance.statistics.read']}>
                  <AttendancePage />
                </PermissionRoute>
              }
            />
            <Route
              path="events"
              element={
                <PermissionRoute anyOf={['events.read', 'events.manage', 'events.staffing.manage', 'events.assign']}>
                  <EventsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="events/new"
              element={
                <PermissionRoute allOf={['events.manage']}>
                  <EventCreatePage />
                </PermissionRoute>
              }
            />
            <Route
              path="events/:eventId"
              element={
                <PermissionRoute anyOf={['events.read', 'events.manage', 'events.staffing.manage', 'events.assign']}>
                  <EventDetailPage />
                </PermissionRoute>
              }
            />
            {/* Former Machines & Jobs URLs keep working: the area moved to /workshop with the same sub-paths. */}
            <Route path="machine-logbook" element={<LegacyRedirect from="/machine-logbook" to="/workshop/jobs" />} />
            <Route
              path="machine-logbook/overview"
              element={<LegacyRedirect from="/machine-logbook/overview" to="/workshop/jobs" />}
            />
            <Route path="machine-logbook/*" element={<LegacyRedirect from="/machine-logbook" to="/workshop" />} />
            <Route path="workshop" element={<MachineLogbookLayout />}>
              <Route index element={<Navigate to={machineLogbookPaths.jobs()} replace />} />
              <Route
                path="jobs"
                element={
                  <PermissionRoute allOf={['machine_jobs.read']}>
                    <JobsPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="recycle-bin"
                element={
                  <PermissionRoute allOf={['machine_jobs.delete']}>
                    <RecycleBinPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="jobs/runs/:runId"
                element={
                  <PermissionRoute allOf={['machine_jobs.read']}>
                    <RunDetailPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="jobs/prints/:printId"
                element={<IdRedirect param="printId" to={machineLogbookPaths.run} />}
              />
              <Route
                path="jobs/:jobId"
                element={
                  <PermissionRoute allOf={['machine_jobs.read']}>
                    <JobDetailPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="machines"
                element={
                  <PermissionRoute allOf={['machines.read']}>
                    <MachinesPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="machines/:machineId"
                element={
                  <PermissionRoute allOf={['machines.read']}>
                    <MachineDetailPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="inventory"
                element={
                  <PermissionRoute allOf={['inventory.read']}>
                    <InventoryPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="inventory/materials/:materialId"
                element={
                  <PermissionRoute allOf={['inventory.read']}>
                    <MaterialDetailPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="inventory/spools/:spoolId"
                element={
                  <PermissionRoute allOf={['inventory.read']}>
                    <FilamentSpoolDetailPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="statistics"
                element={<LegacyRedirect from="/workshop/statistics" to={machineLogbookPaths.statistics()} />}
              />
              {/* Former URLs. Static segments rank above `:materialId`, so "materials", "spools" and "products" never become an ID. */}
              <Route
                path="inventory/materials"
                element={<Navigate to={machineLogbookPaths.inventory('articles')} replace />}
              />
              <Route
                path="inventory/spools"
                element={<Navigate to={machineLogbookPaths.inventory('spools')} replace />}
              />
              <Route
                path="inventory/products"
                element={<Navigate to={machineLogbookPaths.inventory('articles')} replace />}
              />
              <Route
                path="inventory/:materialId"
                element={<IdRedirect param="materialId" to={machineLogbookPaths.material} />}
              />
              <Route path="spools" element={<Navigate to={machineLogbookPaths.inventory('spools')} replace />} />
              <Route path="spools/:spoolId" element={<IdRedirect param="spoolId" to={machineLogbookPaths.spool} />} />
              <Route
                path="machines/:machineId/printer"
                element={
                  <PermissionRoute allOf={['machines.read']}>
                    <MachineDetailPage section="printer" />
                  </PermissionRoute>
                }
              />
            </Route>
            <Route path="supervisors" element={<LegacyRedirect from="/supervisors" to="/people/staffing" />} />
            <Route
              path="open-days"
              element={
                <PermissionRoute anyOf={['open_days.read', 'open_days.manage']}>
                  <OpenDaysPage />
                </PermissionRoute>
              }
            />
            <Route
              path="open-days/:periodId"
              element={
                <PermissionRoute anyOf={['open_days.read', 'open_days.manage']}>
                  <OpenDayPeriodPage />
                </PermissionRoute>
              }
            />
            <Route
              path="open-days/:periodId/days/:openDayId"
              element={
                <PermissionRoute anyOf={['open_days.read', 'open_days.manage']}>
                  <OpenDayRedirect />
                </PermissionRoute>
              }
            />
            <Route
              path="open-days/:periodId/schedule"
              element={
                <PermissionRoute allOf={['open_days.manage']}>
                  <OpenDayScheduleRedirect />
                </PermissionRoute>
              }
            />
            <Route
              path="open-days/manage"
              element={
                <PermissionRoute allOf={['open_days.manage']}>
                  <OpenDayBreaksRedirect />
                </PermissionRoute>
              }
            />
            <Route path="website" element={<Navigate to="/website/posts" replace />} />
            <Route
              path="website/posts"
              element={
                <PermissionRoute allOf={['website.read']}>
                  <WebsitePostsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/posts/new"
              element={
                <PermissionRoute allOf={['website.manage']}>
                  <WebsitePostEditorPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/posts/:postId"
              element={
                <PermissionRoute allOf={['website.read']}>
                  <WebsitePostEditorPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/notices"
              element={
                <PermissionRoute allOf={['website.read']}>
                  <WebsiteNoticesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/material"
              element={
                <PermissionRoute allOf={['website.read']}>
                  <WebsiteMaterialPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/devices"
              element={
                <PermissionRoute allOf={['website.read']}>
                  <WebsiteDevicesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/devices/new"
              element={
                <PermissionRoute allOf={['website.manage']}>
                  <WebsiteDeviceEditorPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/devices/:deviceId"
              element={
                <PermissionRoute allOf={['website.read']}>
                  <WebsiteDeviceEditorPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/images"
              element={
                <PermissionRoute allOf={['website.read']}>
                  <WebsiteImagesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="website/connection"
              element={
                <PermissionRoute allOf={['website.connection.manage']}>
                  <WebsiteConnectionPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage"
              element={
                <PermissionRoute allOf={['signage.read']}>
                  <SignageDisplaysPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage/displays/:displayId"
              element={
                <PermissionRoute allOf={['signage.read']}>
                  <SignageDisplayDetailPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage/groups/:groupId"
              element={
                <PermissionRoute allOf={['signage.read']}>
                  <SignageGroupDetailPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage/embeds"
              element={
                <PermissionRoute allOf={['signage.read']}>
                  <SignageWebEmbedsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage/embeds/:embedId"
              element={
                <PermissionRoute allOf={['signage.read']}>
                  <SignageWebEmbedDetailPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage/announcements"
              element={
                <PermissionRoute anyOf={['signage.read', 'signage.override']}>
                  <SignageAnnouncementsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage/content"
              element={
                <PermissionRoute allOf={['signage.read']}>
                  <SignageContentPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage/scenes/:sceneId"
              element={
                <PermissionRoute allOf={['signage.read']}>
                  <SignageSceneEditorPage />
                </PermissionRoute>
              }
            />
            <Route
              path="signage/media"
              element={
                <PermissionRoute allOf={['signage.read']}>
                  <SignageMediaPage />
                </PermissionRoute>
              }
            />
            <Route path="settings" element={<SettingsRoute />} />
            <Route
              path="settings/single-sign-on"
              element={
                <PermissionRoute anyOf={['oidc.manage', 'scim.manage']}>
                  <SingleSignOnPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/devices-sessions/*"
              element={
                <PermissionRoute
                  anyOf={['session_policies.manage', 'managed_devices.read', 'visitor_enrollment.manage']}
                >
                  <DevicesSessionsPage />
                </PermissionRoute>
              }
            />
            <Route path="settings/oidc" element={<Navigate to="/settings/single-sign-on?tab=oidc" replace />} />
            <Route path="settings/scim" element={<Navigate to="/settings/single-sign-on?tab=scim" replace />} />
            <Route
              path="settings/session-policies"
              element={<Navigate to="/settings/devices-sessions?tab=session-policies" replace />}
            />
            <Route
              path="settings/managed-devices"
              element={<Navigate to="/settings/devices-sessions?tab=managed-devices" replace />}
            />
            <Route path="settings/open-days" element={<Navigate to="/people/staffing?tab=rules" replace />} />
            <Route
              path="settings/trainings"
              element={
                <PermissionRoute allOf={['trainings.manage']}>
                  <TrainingsSettingsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/working-groups"
              element={
                <PermissionRoute allOf={['working_groups.read']}>
                  <WorkingGroupsSettingsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="working-groups/tasks"
              element={
                <PermissionRoute allOf={['working_groups.read']}>
                  <WorkingGroupTasksPage />
                </PermissionRoute>
              }
            />
            <Route
              path="working-groups/purchases"
              element={
                <PermissionRoute allOf={['working_groups.read']}>
                  <PurchasesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="working-groups/projects"
              element={
                <PermissionRoute allOf={['working_groups.read']}>
                  <ProjectsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="working-groups/projects/:projectId"
              element={
                <PermissionRoute allOf={['working_groups.read']}>
                  <ProjectPage />
                </PermissionRoute>
              }
            />
            <Route
              path="working-groups/budget"
              element={
                <PermissionRoute allOf={['working_groups.read', 'working_group_finances.manage']}>
                  <BudgetPage />
                </PermissionRoute>
              }
            />
            <Route
              path="working-groups"
              element={
                <PermissionRoute allOf={['working_groups.read']}>
                  <WorkingGroupsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/surveys/*"
              element={
                <PermissionRoute anyOf={['surveys.read', 'surveys.manage']}>
                  <SurveyAdminPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/notifications/*"
              element={
                <PermissionRoute anyOf={['notification_rules.read']}>
                  <NotificationCenterPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/laborordnung"
              element={
                <PermissionRoute
                  anyOf={['laborordnung.read', 'laborordnung.manage', 'laborordnung.confirmations.read']}
                >
                  <LaborordnungPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/configuration-transfer"
              element={
                <PermissionRoute anyOf={['configuration.export', 'configuration.import']}>
                  <ConfigurationTransferPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/local-services"
              element={
                <PermissionRoute allOf={['printer_connectors.read']}>
                  <LocalServicesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/printer-connectors"
              element={<Navigate to={machineLogbookPaths.connectors()} replace />}
            />
            <Route
              path="settings/visitor-enrollment"
              element={<Navigate to="/settings/devices-sessions?tab=visitor-sign-up" replace />}
            />
            <Route
              path="settings/mail"
              element={
                <PermissionRoute allOf={['mail.manage']}>
                  <MailSettingsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/privacy/categories/:categoryId"
              element={
                <PermissionRoute anyOf={['privacy.read']}>
                  <CategoryRetentionPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/privacy/requests/:requestId"
              element={
                <PermissionRoute anyOf={['privacy.requests.manage']}>
                  <SubjectRequestPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/privacy/:section?"
              element={
                <PermissionRoute anyOf={['privacy.read', 'privacy.settings.manage', 'privacy.requests.manage']}>
                  <PrivacyPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/invoicing"
              element={
                <PermissionRoute allOf={['invoicing.settings.manage']}>
                  <InvoicingSettingsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/pdf-templates"
              element={
                <PermissionRoute allOf={['pdf_templates.manage']}>
                  <PdfTemplatesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/branding-legal"
              element={
                <PermissionRoute allOf={['branding.manage']}>
                  <BrandingLegalSettingsPage />
                </PermissionRoute>
              }
            />
            <Route path="settings/machine-logbook" element={<Navigate to="/pricing" replace />} />
            <Route
              path="people"
              element={
                <PermissionRoute allOf={['people.read.all']}>
                  <UsersPage />
                </PermissionRoute>
              }
            />
            {/* The layout hosts the toast stack, so a deletion can confirm after leaving its page. */}
            <Route element={<MachineLogbookLayout />}>
              <Route
                path="statistics"
                element={
                  <PermissionRoute allOf={['statistics.read']}>
                    <StatisticsPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="orders"
                element={
                  <PermissionRoute allOf={['orders.read']}>
                    <OrdersPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="orders/:orderId"
                element={
                  <PermissionRoute allOf={['orders.read']}>
                    <OrderDetailPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="orders/:orderId/receipt"
                element={
                  <PermissionRoute allOf={['orders.read', 'payments.read']}>
                    <ReceiptPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="payments"
                element={
                  <PermissionRoute allOf={['payments.read']}>
                    <PaymentsPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="payments/:paymentId"
                element={
                  <PermissionRoute allOf={['payments.read']}>
                    <PaymentDetailPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="pricing"
                element={
                  <PermissionRoute allOf={['pricing.read']}>
                    <PricingPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="organizations"
                element={
                  <PermissionRoute allOf={['organizations.read']}>
                    <OrganizationsPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="organizations/:organizationId"
                element={
                  <PermissionRoute allOf={['organizations.read']}>
                    <OrganizationDetailPage />
                  </PermissionRoute>
                }
              />
            </Route>
            <Route
              path="people/staffing"
              element={
                <PermissionRoute allOf={['supervisor_dashboard.read']}>
                  <SupervisorStaffingPage />
                </PermissionRoute>
              }
            />
            <Route
              path="notifications/messages"
              element={
                <PermissionRoute allOf={['notifications.send']}>
                  <MessagesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="people/new"
              element={
                <PermissionRoute allOf={['people.create']}>
                  <UserCreatePage />
                </PermissionRoute>
              }
            />
            <Route
              path="people/merge"
              element={
                <PermissionRoute allOf={['people.merge', 'people.read.all']}>
                  <PeopleMergePage />
                </PermissionRoute>
              }
            />
            <Route
              path="people/:personId"
              element={
                <PermissionRoute allOf={['people.read.all']}>
                  <UserDetailPage />
                </PermissionRoute>
              }
            />
            {/* The former Sales overview; its review of jobs ready to bill lives on the Orders page now. */}
            <Route path="sales" element={<Navigate to="/orders" replace />} />
            <Route path="external-invoicing" element={<Navigate to="/orders?invoice=draft,submitted" replace />} />
            <Route path="external-invoicing/:requestId" element={<ExternalInvoiceRedirect />} />
            <Route
              path="audit-log"
              element={
                <PermissionRoute allOf={['audit.read']}>
                  <ActivityPage />
                </PermissionRoute>
              }
            />
            <Route path="help" element={<HelpPage />} />
            <Route path="help/:articleId" element={<HelpArticlePage />} />
            <Route path="about" element={<AboutPage />} />
            <Route path="settings/users/*" element={<LegacyRedirect from="/settings/users" to="/people" />} />
            <Route path="settings/activity" element={<LegacyRedirect from="/settings/activity" to="/audit-log" />} />
            <Route
              path="settings/roles"
              element={
                <PermissionRoute allOf={['roles.read']}>
                  <RolesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/roles/new"
              element={
                <PermissionRoute allOf={['roles.read', 'roles.manage']}>
                  <RolesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="settings/roles/:roleId"
              element={
                <PermissionRoute allOf={['roles.read']}>
                  <RolesPage />
                </PermissionRoute>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </DeviceBridgeProvider>
  );
}
