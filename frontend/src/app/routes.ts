import { lazy } from 'react';

export const LoginPage = lazy(() =>
  import('../features/auth/LoginPage').then(({ LoginPage }) => ({ default: LoginPage })),
);
export const ResetPasswordPage = lazy(() =>
  import('../features/auth/ResetPasswordPage').then(({ ResetPasswordPage }) => ({ default: ResetPasswordPage })),
);
export const InvitationPage = lazy(() =>
  import('../features/auth/ResetPasswordPage').then(({ InvitationPage }) => ({ default: InvitationPage })),
);
export const EmailVerificationPage = lazy(() =>
  import('../features/auth/ResetPasswordPage').then(({ EmailVerificationPage }) => ({
    default: EmailVerificationPage,
  })),
);
export const LegalPage = lazy(() =>
  import('../features/branding/LegalPage').then(({ LegalPage }) => ({ default: LegalPage })),
);
export const HelpPage = lazy(() => import('../features/help/HelpPage').then(({ HelpPage }) => ({ default: HelpPage })));
export const HelpArticlePage = lazy(() =>
  import('../features/help/HelpArticlePage').then(({ HelpArticlePage }) => ({ default: HelpArticlePage })),
);
export const ProfilePage = lazy(() =>
  import('../features/profile/ProfilePage').then(({ ProfilePage }) => ({ default: ProfilePage })),
);
export const ExternalInvoiceRedirect = lazy(() =>
  import('../features/orders/ExternalInvoiceRedirect').then(({ ExternalInvoiceRedirect }) => ({
    default: ExternalInvoiceRedirect,
  })),
);
export const OrdersPage = lazy(() =>
  import('../features/orders/OrdersPage').then(({ OrdersPage }) => ({ default: OrdersPage })),
);
export const OrderDetailPage = lazy(() =>
  import('../features/orders/OrderDetailPage').then(({ OrderDetailPage }) => ({ default: OrderDetailPage })),
);
export const ReceiptPage = lazy(() =>
  import('../features/orders/ReceiptPage').then(({ ReceiptPage }) => ({ default: ReceiptPage })),
);
export const PaymentsPage = lazy(() =>
  import('../features/orders/PaymentsPage').then(({ PaymentsPage }) => ({ default: PaymentsPage })),
);
export const PaymentDetailPage = lazy(() =>
  import('../features/orders/PaymentDetailPage').then(({ PaymentDetailPage }) => ({ default: PaymentDetailPage })),
);
export const PricingPage = lazy(() =>
  import('../features/pricing/PricingPage').then(({ PricingPage }) => ({ default: PricingPage })),
);
export const MachineLogbookLayout = lazy(() =>
  import('../features/machinelogbook/shared/MachineLogbookLayout').then(({ MachineLogbookLayout }) => ({
    default: MachineLogbookLayout,
  })),
);
export const JobsPage = lazy(() =>
  import('../features/machinelogbook/JobsPage').then(({ JobsPage }) => ({ default: JobsPage })),
);
export const JobDetailPage = lazy(() =>
  import('../features/machinelogbook/JobDetailPage').then(({ JobDetailPage }) => ({ default: JobDetailPage })),
);
export const RunDetailPage = lazy(() =>
  import('../features/machinelogbook/RunDetailPage').then(({ RunDetailPage }) => ({ default: RunDetailPage })),
);
export const InventoryPage = lazy(() =>
  import('../features/machinelogbook/InventoryPage').then(({ InventoryPage }) => ({ default: InventoryPage })),
);
export const MaterialDetailPage = lazy(() =>
  import('../features/machinelogbook/MaterialDetailPage').then(({ MaterialDetailPage }) => ({
    default: MaterialDetailPage,
  })),
);
export const FilamentSpoolDetailPage = lazy(() =>
  import('../features/machinelogbook/FilamentSpoolDetailPage').then(({ FilamentSpoolDetailPage }) => ({
    default: FilamentSpoolDetailPage,
  })),
);
export const MachinesPage = lazy(() =>
  import('../features/machinelogbook/MachinesPage').then(({ MachinesPage }) => ({ default: MachinesPage })),
);
export const MachineDetailPage = lazy(() =>
  import('../features/machinelogbook/MachineDetailPage').then(({ MachineDetailPage }) => ({
    default: MachineDetailPage,
  })),
);
export const StatisticsPage = lazy(() =>
  import('../features/machinelogbook/StatisticsPage').then(({ StatisticsPage }) => ({ default: StatisticsPage })),
);
export const RecycleBinPage = lazy(() =>
  import('../features/machinelogbook/RecycleBinPage').then(({ RecycleBinPage }) => ({ default: RecycleBinPage })),
);
export const SignageDisplaysPage = lazy(() =>
  import('../features/signage/DisplaysPage').then(({ DisplaysPage }) => ({ default: DisplaysPage })),
);
export const SignageDisplayDetailPage = lazy(() =>
  import('../features/signage/DisplayDetailPage').then(({ DisplayDetailPage }) => ({ default: DisplayDetailPage })),
);
export const SignageWebEmbedsPage = lazy(() =>
  import('../features/signage/WebEmbedsPage').then(({ WebEmbedsPage }) => ({ default: WebEmbedsPage })),
);
export const SignageWebEmbedDetailPage = lazy(() =>
  import('../features/signage/WebEmbedDetailPage').then(({ WebEmbedDetailPage }) => ({
    default: WebEmbedDetailPage,
  })),
);
export const SignageGroupDetailPage = lazy(() =>
  import('../features/signage/GroupDetailPage').then(({ GroupDetailPage }) => ({ default: GroupDetailPage })),
);
export const SignageAnnouncementsPage = lazy(() =>
  import('../features/signage/AnnouncementsPage').then(({ AnnouncementsPage }) => ({ default: AnnouncementsPage })),
);
export const SignageContentPage = lazy(() =>
  import('../features/signage/ContentPage').then(({ ContentPage }) => ({ default: ContentPage })),
);
export const SignageSceneEditorPage = lazy(() =>
  import('../features/signage/SceneEditorPage').then(({ SceneEditorPage }) => ({ default: SceneEditorPage })),
);
export const SignageMediaPage = lazy(() =>
  import('../features/signage/MediaPage').then(({ MediaPage }) => ({ default: MediaPage })),
);
export const WebsitePostsPage = lazy(() =>
  import('../features/website/PostsPage').then(({ PostsPage }) => ({ default: PostsPage })),
);
export const WebsitePostEditorPage = lazy(() =>
  import('../features/website/PostEditorPage').then(({ PostEditorPage }) => ({ default: PostEditorPage })),
);
export const WebsiteNoticesPage = lazy(() =>
  import('../features/website/NoticesPage').then(({ NoticesPage }) => ({ default: NoticesPage })),
);
export const WebsiteMaterialPage = lazy(() =>
  import('../features/website/MaterialPage').then(({ MaterialPage }) => ({ default: MaterialPage })),
);
export const WebsiteDevicesPage = lazy(() =>
  import('../features/website/DevicesPage').then(({ DevicesPage }) => ({ default: DevicesPage })),
);
export const WebsiteDeviceEditorPage = lazy(() =>
  import('../features/website/DeviceEditorPage').then(({ DeviceEditorPage }) => ({ default: DeviceEditorPage })),
);
export const WebsiteImagesPage = lazy(() =>
  import('../features/website/ImagesPage').then(({ ImagesPage }) => ({ default: ImagesPage })),
);
export const WebsiteConnectionPage = lazy(() =>
  import('../features/website/ConnectionPage').then(({ ConnectionPage }) => ({ default: ConnectionPage })),
);
export const OpenDaysPage = lazy(() =>
  import('../features/opendays/OpenDaysPage').then(({ OpenDaysPage }) => ({ default: OpenDaysPage })),
);
export const OpenDayPeriodPage = lazy(() =>
  import('../features/opendays/OpenDayPeriodPage').then(({ OpenDayPeriodPage }) => ({ default: OpenDayPeriodPage })),
);
export const OpenDayRedirect = lazy(() =>
  import('../features/opendays/OpenDayRedirect').then(({ OpenDayRedirect }) => ({ default: OpenDayRedirect })),
);
export const OpenDayBreaksRedirect = lazy(() =>
  import('../features/opendays/OpenDayRedirect').then(({ OpenDayBreaksRedirect }) => ({
    default: OpenDayBreaksRedirect,
  })),
);
export const MessagesPage = lazy(() =>
  import('../features/notifications/MessagesPage').then(({ MessagesPage }) => ({ default: MessagesPage })),
);
export const WorkingGroupsPage = lazy(() =>
  import('../features/workinggroups/WorkingGroupsPage').then(({ WorkingGroupsPage }) => ({
    default: WorkingGroupsPage,
  })),
);
export const WorkingGroupTasksPage = lazy(() =>
  import('../features/workinggroups/WorkingGroupTasksPage').then(({ WorkingGroupTasksPage }) => ({
    default: WorkingGroupTasksPage,
  })),
);
export const PurchasesPage = lazy(() =>
  import('../features/workinggroups/PurchasesPage').then(({ PurchasesPage }) => ({
    default: PurchasesPage,
  })),
);
export const ProjectsPage = lazy(() =>
  import('../features/workinggroups/ProjectsPage').then(({ ProjectsPage }) => ({
    default: ProjectsPage,
  })),
);
export const ProjectPage = lazy(() =>
  import('../features/workinggroups/ProjectPage').then(({ ProjectPage }) => ({
    default: ProjectPage,
  })),
);
export const BudgetPage = lazy(() =>
  import('../features/workinggroups/BudgetPage').then(({ BudgetPage }) => ({
    default: BudgetPage,
  })),
);
export const WorkingGroupsSettingsPage = lazy(() =>
  import('../features/workinggroups/WorkingGroupsSettingsPage').then(({ WorkingGroupsSettingsPage }) => ({
    default: WorkingGroupsSettingsPage,
  })),
);
export const SettingsPage = lazy(() =>
  import('../features/settings/SettingsPage').then(({ SettingsPage }) => ({ default: SettingsPage })),
);
export const SingleSignOnPage = lazy(() =>
  import('../features/settings/SingleSignOnPage').then(({ SingleSignOnPage }) => ({ default: SingleSignOnPage })),
);
export const DevicesSessionsPage = lazy(() =>
  import('../features/settings/DevicesSessionsPage').then(({ DevicesSessionsPage }) => ({
    default: DevicesSessionsPage,
  })),
);
export const ConfigurationTransferPage = lazy(() =>
  import('../features/configtransfer/ConfigurationTransferPage').then(({ ConfigurationTransferPage }) => ({
    default: ConfigurationTransferPage,
  })),
);
export const LocalServicesPage = lazy(() =>
  import('../features/localservices/LocalServicesPage').then(({ LocalServicesPage }) => ({
    default: LocalServicesPage,
  })),
);
export const LaborordnungPage = lazy(() =>
  import('../features/laborordnung/LaborordnungPage').then(({ LaborordnungPage }) => ({ default: LaborordnungPage })),
);
export const InvoicingSettingsPage = lazy(() =>
  import('../features/invoicing/InvoicingSettingsPage').then(({ InvoicingSettingsPage }) => ({
    default: InvoicingSettingsPage,
  })),
);
export const PdfTemplatesPage = lazy(() =>
  import('../features/pdftemplates/PdfTemplatesPage').then(({ PdfTemplatesPage }) => ({ default: PdfTemplatesPage })),
);
export const MailSettingsPage = lazy(() =>
  import('../features/mail/MailSettingsPage').then(({ MailSettingsPage }) => ({ default: MailSettingsPage })),
);
export const BrandingLegalSettingsPage = lazy(() =>
  import('../features/branding/BrandingLegalSettingsPage').then(({ BrandingLegalSettingsPage }) => ({
    default: BrandingLegalSettingsPage,
  })),
);
export const OrganizationsPage = lazy(() =>
  import('../features/organizations/OrganizationsPage').then(({ OrganizationsPage }) => ({
    default: OrganizationsPage,
  })),
);
export const OrganizationDetailPage = lazy(() =>
  import('../features/organizations/OrganizationDetailPage').then(({ OrganizationDetailPage }) => ({
    default: OrganizationDetailPage,
  })),
);
export const UsersPage = lazy(() =>
  import('../features/users/UsersPage').then(({ UsersPage }) => ({ default: UsersPage })),
);
export const SupervisorStaffingPage = lazy(() =>
  import('../features/users/SupervisorStaffingPage').then(({ SupervisorStaffingPage }) => ({
    default: SupervisorStaffingPage,
  })),
);
export const PeopleMergePage = lazy(() =>
  import('../features/users/merge/PeopleMergePage').then(({ PeopleMergePage }) => ({ default: PeopleMergePage })),
);
export const UserCreatePage = lazy(() =>
  import('../features/users/UserCreatePage').then(({ UserCreatePage }) => ({ default: UserCreatePage })),
);
export const UserDetailPage = lazy(() =>
  import('../features/users/UserDetailPage').then(({ UserDetailPage }) => ({ default: UserDetailPage })),
);
export const ActivityPage = lazy(() =>
  import('../features/audit/ActivityPage').then(({ ActivityPage }) => ({ default: ActivityPage })),
);
export const AboutPage = lazy(() => import('./AboutPage').then(({ AboutPage }) => ({ default: AboutPage })));
export const RolesPage = lazy(() =>
  import('../features/roles/RolesPage').then(({ RolesPage }) => ({ default: RolesPage })),
);
export const EventsPage = lazy(() =>
  import('../features/events/EventsPage').then(({ EventsPage }) => ({ default: EventsPage })),
);
export const EventCreatePage = lazy(() =>
  import('../features/events/EventCreatePage').then(({ EventCreatePage }) => ({ default: EventCreatePage })),
);
export const EventDetailPage = lazy(() =>
  import('../features/events/EventPage').then(({ EventPage }) => ({ default: EventPage })),
);
export const PublicEventPage = lazy(() =>
  import('../features/events/PublicEventPage').then(({ PublicEventPage }) => ({ default: PublicEventPage })),
);
export const EventSignupManagementPage = lazy(() =>
  import('../features/events/EventSignupManagementPage').then(({ EventSignupManagementPage }) => ({
    default: EventSignupManagementPage,
  })),
);
export const EventRegistrationManagementPage = lazy(() =>
  import('../features/events/EventRegistrationManagementPage').then(({ EventRegistrationManagementPage }) => ({
    default: EventRegistrationManagementPage,
  })),
);
export const NotificationSettingsPage = lazy(() => import('../features/notificationsettings/NotificationSettingsPage'));
export const PrintPage = lazy(() => import('../features/printpage/PrintPage'));
export const LabRulesConfirmPage = lazy(() => import('../features/laborordnung/confirm/LabRulesConfirmPage'));
export const VisitorKioskPage = lazy(() =>
  import('../features/kiosk/VisitorKioskPage').then(({ VisitorKioskPage }) => ({
    default: VisitorKioskPage,
  })),
);
// The phone page of a visitor upload link: public, outside the application shell.
export const PhoneUploadPage = lazy(() => import('../features/visitfiles/PhoneUploadPage'));
export const PublicSurveyPage = lazy(() =>
  import('../features/surveys/PublicSurveyPage').then(({ PublicSurveyPage }) => ({ default: PublicSurveyPage })),
);
export const AttendancePage = lazy(() =>
  import('../features/attendance/AttendancePage').then(({ AttendancePage }) => ({ default: AttendancePage })),
);
export const SurveyAdminPage = lazy(() =>
  import('../features/surveys/SurveyAdminPage').then(({ SurveyAdminPage }) => ({ default: SurveyAdminPage })),
);
export const DashboardPage = lazy(() =>
  import('../features/dashboard/DashboardPage').then(({ DashboardPage }) => ({ default: DashboardPage })),
);
export const TrainingsSettingsPage = lazy(() =>
  import('../features/trainings/TrainingsSettingsPage').then(({ TrainingsSettingsPage }) => ({
    default: TrainingsSettingsPage,
  })),
);

export const PrivacyPage = lazy(() =>
  import('../features/privacy/PrivacyPage').then(({ PrivacyPage }) => ({ default: PrivacyPage })),
);

export const CategoryRetentionPage = lazy(() =>
  import('../features/privacy/CategoryRetentionPage').then(({ CategoryRetentionPage }) => ({
    default: CategoryRetentionPage,
  })),
);

export const SubjectRequestPage = lazy(() =>
  import('../features/privacy/SubjectRequestPage').then(({ SubjectRequestPage }) => ({
    default: SubjectRequestPage,
  })),
);
export const NotificationCenterPage = lazy(() =>
  import('../features/notificationcenter/NotificationCenterPage').then(({ NotificationCenterPage }) => ({
    default: NotificationCenterPage,
  })),
);
export const MyNotificationsPage = lazy(() =>
  import('../features/mynotifications/MyNotificationsPage').then(({ MyNotificationsPage }) => ({
    default: MyNotificationsPage,
  })),
);
export const SubscriptionPage = lazy(() =>
  import('../features/mynotifications/SubscriptionPage').then(({ SubscriptionPage }) => ({
    default: SubscriptionPage,
  })),
);
