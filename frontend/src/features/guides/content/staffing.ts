import { hasPermission } from '../../auth/permissions';
import type { GuideDefinition } from '../types';

const canManage = (user: Parameters<GuideDefinition['requires']>[0]) => hasPermission(user, 'open_days.manage');

export const staffingGuides: GuideDefinition[] = [
  {
    id: 'staffing-tour',
    suggestOn: /^\/people\/staffing/,
    area: 'open-days',
    title: 'Staffing tour',
    summary: 'See who gets or loses room access, act on a person and read the staffing rules.',
    duration: '3 min',
    kind: 'tour',
    demo: false,
    requires: (user) => hasPermission(user, 'supervisor_dashboard.read'),
    steps: [
      {
        id: 'nav-staffing',
        title: 'Go to Staffing',
        body: 'Staffing is in the People menu. Click it to continue.',
        route: '/dashboard',
        target: '[data-guide="nav-people-staffing"]',
        placement: 'right',
        advance: { kind: 'route', pattern: /^\/people\/staffing/ },
      },
      {
        id: 'sections',
        title: 'People and Rules',
        body: 'People shows every supervisor and trainee with their room access and open days. Rules holds the minimums and what someone needs for room access.',
        target: '[aria-label="Staffing sections"]',
        placement: 'bottom',
      },
      {
        id: 'todos',
        title: 'What is to do',
        body: 'Above the table you see who has earned room access again, who no longer has, and which trainees are ready for supervisor. A list disappears when nobody is on it.\n\nThe app does not open doors: change the access in the access system, then record it here. Somebody recorded without access can only read in the app and sign up for open days and events.',
        target: '.st-todos',
        placement: 'bottom',
        highlight: 'element',
      },
      {
        id: 'table',
        title: 'The people table',
        body: 'Search by name, narrow the table with the buttons and Filters, sort by a column heading and export what you see as CSV. Choose another semester above the table; room access always follows the current one.',
        target: '.st-table',
        placement: 'top',
        highlight: 'element',
      },
      {
        id: 'row',
        title: 'Open a person',
        body: 'Click a row to see that person in the panel.',
        target: '.st-table tbody tr',
        placement: 'bottom',
        advance: { kind: 'click' },
      },
      {
        id: 'panel',
        title: 'The person panel',
        body: 'It shows whether the person has room access and what they still need for it, their open days, earlier semesters and trainings.\n\nThe menu in the panel header changes the membership (Supervisor, Trainee or Visitor) and excuses someone for the semester, so their minimum drops to zero. "Assign" puts them into a free place.',
        target: 'aside[aria-label="Person details"]',
        placement: 'left',
        highlight: 'element',
      },
      {
        id: 'rules-tab',
        title: 'Open the rules',
        body: 'Click "Rules".',
        target: '[aria-label="Staffing sections"] [role="tab"]:not([aria-selected="true"])',
        placement: 'bottom',
        advance: { kind: 'click' },
      },
      {
        id: 'rules',
        title: 'Staffing rules',
        body: 'Set the open days per semester for supervisors and trainees, after how many open days a trainee is ready for supervisor, how a day is counted and how many days ahead an empty place raises a warning. Room access says what someone needs to earn it. Exceptions give people with a certain extra role a lower minimum.',
        target: '.st-rules',
        placement: 'top',
        highlight: 'element',
      },
      {
        id: 'edit-rules',
        title: 'Saving changes',
        body: 'Changes apply when you save them. Only people who manage open days can change the rules.',
        requires: canManage,
      },
    ],
  },
];
