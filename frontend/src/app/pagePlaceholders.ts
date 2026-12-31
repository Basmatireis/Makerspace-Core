import type { LoadingSkeletonKind } from './LoadingSkeleton';

type Crumb = { label: string; to: string };
type Placeholder = { title: string; kind: LoadingSkeletonKind; breadcrumbs?: Crumb[]; tabs?: string[] };

const crumb = (label: string, to: string): Crumb[] => [{ label, to }];
const settings = (group: string, id: string): Crumb[] => [
  { label: 'Settings', to: '/settings' },
  { label: group, to: `/settings#${id}` },
];
const access = settings('Access & identity', 'access');
const lab = settings('Lab operations', 'lab');
const communication = settings('Communication & appearance', 'communication');
const sales = settings('Sales & invoicing', 'sales');
const localServices = settings('Local services', 'local-services');
const data = settings('Data', 'data');

// The longest path that matches counts; `*` stands for one segment, a missing entry for a page without a title.
const PAGES: Record<string, [title: string, kind: LoadingSkeletonKind, breadcrumbs?: Crumb[]]> = {
  '/dashboard': ['Dashboard', 'dashboard'],
  '/workshop/jobs': ['Jobs', 'list-panel'],
  '/workshop/jobs/*': ['Job', 'detail', crumb('Jobs', '/workshop/jobs')],
  '/workshop/machines': ['Machines', 'list-panel'],
  '/workshop/machines/*': ['Machine', 'detail', crumb('Machines', '/workshop/machines')],
  '/workshop/inventory': ['Inventory', 'list-panel'],
  '/workshop/inventory/materials/*': ['Article', 'detail', crumb('Inventory', '/workshop/inventory')],
  '/workshop/inventory/spools/*': ['Spool', 'detail', crumb('Inventory', '/workshop/inventory')],
  '/orders': ['Orders', 'list-panel'],
  '/orders/*': ['Order', 'detail', crumb('Orders', '/orders')],
  '/orders/*/receipt': ['Receipt', 'detail', crumb('Orders', '/orders')],
  '/payments': ['Payments', 'list'],
  '/payments/*': ['Payment', 'detail', crumb('Payments', '/payments')],
  '/open-days': ['Open Days', 'list'],
  '/events': ['Events', 'list'],
  '/events/*': ['Event', 'detail', crumb('Events', '/events')],
  '/attendance': ['Attendance', 'list-panel'],
  '/people': ['People', 'list'],
  '/people/new': ['Add person', 'page', crumb('People', '/people')],
  '/people/merge': ['Merge people', 'list', crumb('People', '/people')],
  '/people/staffing': ['Staffing', 'list-panel'],
  '/people/*': ['Person', 'detail', crumb('People', '/people')],
  '/organizations': ['Organizations', 'list-panel'],
  '/organizations/*': ['Organization', 'detail', crumb('Organizations', '/organizations')],
  '/working-groups': ['Working groups', 'detail'],
  '/working-groups/tasks': ['Tickets & to-dos', 'list-panel'],
  '/working-groups/projects': ['Projects', 'list-panel'],
  '/working-groups/projects/*': ['Project', 'detail', crumb('Projects & purchases', '/working-groups/spending')],
  '/working-groups/purchases': ['Purchases', 'list-panel'],
  '/working-groups/spending': ['Projects & purchases', 'list-panel'],
  '/working-groups/budget': ['Budget', 'list-panel'],
  '/announcements': ['Announcements', 'list-panel'],
  '/website/posts': ['Articles', 'list'],
  '/website/posts/*': ['Article', 'detail', crumb('Articles', '/website/posts')],
  '/signage': ['Signage', 'cards'],
  '/signage/displays/*': ['Display', 'detail', crumb('Signage', '/signage')],
  '/signage/groups/*': ['Group', 'detail', crumb('Signage', '/signage')],
  '/signage/content': ['Signage', 'cards'],
  '/signage/scenes/*': ['Screen', 'page', crumb('Signage', '/signage/content')],
  '/signage/media': ['Media', 'list-panel'],
  '/statistics': ['Statistics', 'detail'],
  '/audit-log': ['Audit Log', 'list'],
  '/profile': ['Profile', 'page'],
  '/help': ['Help', 'page'],
  '/about': ['About', 'page'],
  '/settings': ['Settings', 'page'],
  '/settings/roles': ['Roles & Permissions', 'page', access],
  '/settings/single-sign-on': ['Single sign-on', 'page', access],
  '/settings/devices-sessions': ['Devices & sessions', 'page', access],
  '/settings/machines': ['Machine setup', 'page', lab],
  '/settings/trainings': ['Trainings & competencies', 'page', lab],
  '/settings/working-groups': ['Working groups', 'page', lab],
  '/settings/laborordnung': ['Lab Rules', 'page', lab],
  '/settings/surveys': ['Surveys', 'page', lab],
  '/settings/mail': ['Email delivery', 'page', communication],
  '/settings/notifications': ['Notification center', 'page', communication],
  '/settings/branding-legal': ['Branding & legal', 'page', communication],
  '/settings/website': ['Website', 'page', communication],
  '/settings/invoicing': ['Invoicing', 'page', sales],
  '/settings/pdf-templates': ['PDF templates', 'page', sales],
  '/settings/local-services': ['Printer connectors', 'page', localServices],
  '/settings/configuration-transfer': ['Export & import', 'page', data],
  '/settings/privacy': ['Privacy & data retention', 'page', data],
  '/settings/privacy/categories/*': ['Edit retention', 'page', data],
  '/settings/privacy/requests/*': ['Data request', 'detail', data],
  '/settings/notifications/rules/*': ['Rule', 'page', communication],
  '/settings/surveys/*': ['Survey', 'page', lab],
  '/profile/notifications/subscriptions/*': ['Subscription', 'page', crumb('Your account', '/profile')],
};

// Tabs in the header, which move into a row of their own where they do not fit: with their labels the placeholder needs
// the same room, so the page does not move down later. Tabs that only some people have are left out.
const GROUPS = ['All groups', 'Working group', 'Working group'];
const SIGNAGE = ['Displays', 'Screens'];
const TABS: Record<string, string[]> = {
  '/workshop/jobs': ['All', 'Needs attention', 'Recycle bin'],
  '/workshop/machines': ['Machines', 'Maintenance'],
  '/workshop/machines/*': ['Overview', 'Runs', 'Maintenance', 'Settings'],
  '/workshop/inventory': ['Articles', 'Spools', 'Categories', 'Price groups', 'Recycle bin'],
  '/orders': ['Open (10)', 'Needs attention (1)', 'Paid (100)', 'Cancelled (10)'],
  '/payments': ['Cash register', 'Cashbook'],
  '/people/staffing': ['People', 'Rules'],
  '/people/*': ['Overview', 'Account & roles', 'Notifications'],
  '/working-groups': GROUPS,
  '/working-groups/tasks': GROUPS,
  '/working-groups/projects': GROUPS,
  '/working-groups/purchases': GROUPS,
  '/working-groups/spending': GROUPS,
  '/signage': SIGNAGE,
  '/signage/content': SIGNAGE,
  '/statistics': ['Overview', 'Machines', 'Materials', 'Money', 'Explore'],
  '/profile': ['Profile', 'Sign-in & security', 'Notifications'],
  '/settings/machines': ['Processes', 'Printer error codes'],
  '/settings/branding-legal': ['Organization & colors', 'Assets', 'Legal'],
};

const NO_TITLE: Placeholder = { title: '', kind: 'page' };

/** What the page at `pathname` looks like before it has loaded. */
export function pagePlaceholder(pathname: string): Placeholder {
  for (let parts = pathname.split('/').filter(Boolean); parts.length > 0; parts = parts.slice(0, -1)) {
    // An own entry such as /people/new comes before /people/*.
    const keys = [parts, [...parts.slice(0, -1), '*'], [...parts.slice(0, -2), '*', ...parts.slice(-1)]];
    for (const key of keys) {
      const path = `/${key.join('/')}`;
      const page = PAGES[path];
      if (page) return { title: page[0], kind: page[1], breadcrumbs: page[2], tabs: TABS[path] };
    }
  }
  return NO_TITLE;
}
