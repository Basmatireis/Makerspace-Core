import { screen } from '@testing-library/react';
import type {
  WorkingGroupBudget,
  WorkingGroupBudgetPeriod,
  WorkingGroupForm,
  WorkingGroupProject,
  WorkingGroupPurchase,
  WorkingGroupSummary,
} from '../../api/generated/models';
import { fixturePersonId, otherPersonId } from '../../test/fixtures';

/** Data for the tests of purchases, projects and their forms. */
export const printId = '0192f6f8-743e-7c77-a349-cd07c3e8e001';
export const woodId = '0192f6f8-743e-7c77-a349-cd07c3e8e002';
export const periodId = '0192f6f8-743e-7c77-a349-cd07c3e8a001';
export const pid = (n: number) => `0192f6f8-743e-7c77-a349-cd07c3e8d${String(n).padStart(3, '0')}`;
export const itemId = pid(500);
export const offerIds = [pid(601), pid(602), pid(603)] as const;
export const ada = { personId: fixturePersonId, displayName: 'Ada Lovelace' };
export const grace = { personId: otherPersonId, displayName: 'Grace Hopper' };

export const groupSummary = (id: string, name: string, isMember: boolean): WorkingGroupSummary => ({
  id,
  name,
  description: '',
  lead: grace,
  memberCount: 3,
  machineCount: 0,
  isMember,
  isLead: false,
});

export const period: WorkingGroupBudgetPeriod = {
  id: periodId,
  name: 'Year 2026',
  startsOn: '2026-01-01',
  endsOn: '2026-12-31',
  totalAmount: '1000.00',
  closed: false,
  current: true,
  version: 1,
  createdAt: '2026-01-01T00:00:00Z',
};

export const budget: WorkingGroupBudget = {
  period,
  groups: [
    { groupId: printId, groupName: 'Printing', given: '400.00', spent: '50.00', reserved: '30.00', free: '320.00' },
    { groupId: woodId, groupName: 'Woodworking', given: '100.00', spent: '0.00', reserved: '0.00', free: '100.00' },
  ],
  totals: {
    totalAmount: '1000.00',
    givenSum: '500.00',
    keptBack: '500.00',
    spentSum: '50.00',
    reservedSum: '30.00',
    freeSum: '420.00',
  },
};

export const purchase = (n: number, over: Partial<WorkingGroupPurchase> = {}): WorkingGroupPurchase => ({
  id: pid(n),
  groupId: printId,
  groupName: 'Printing',
  periodId,
  periodName: 'Year 2026',
  periodClosed: false,
  item: `Item ${n}`,
  quantity: 2,
  unitPrice: '10.00',
  estimatedTotal: '20.00',
  how: 'central',
  status: 'wanted',
  requester: ada,
  needsProject: false,
  hasAttachment: false,
  hasReceipt: false,
  createdAt: '2026-03-01T10:00:00Z',
  canApprove: false,
  canDecline: false,
  canHandInReceipt: false,
  canMarkArrived: false,
  canMarkRefunded: false,
  canDelete: false,
  canEdit: false,
  version: 3,
  ...over,
});

/** An invoice form that waits for the signature of management. */
export const form = (n: number, over: Partial<WorkingGroupForm> = {}): WorkingGroupForm => ({
  id: pid(n),
  kind: 'incoming_invoice',
  status: 'sign',
  title: `Form ${n}`,
  projectNumber: '',
  pay: 'refund',
  payee: ada,
  payeeName: 'Ada Lovelace',
  amount: '20.00',
  createdBy: ada,
  createdAt: '2026-03-02T10:00:00Z',
  invoices: [],
  hasSignedFile: false,
  signatures: [],
  onPaper: false,
  offerFiles: 0,
  withRequest: false,
  waitingFor: 'management',
  canEdit: false,
  canWithdraw: false,
  canDownload: true,
  canSign: false,
  canSend: false,
  canAnswer: false,
  version: 5,
  ...over,
});

export const project = (n: number, over: Partial<WorkingGroupProject> = {}): WorkingGroupProject => ({
  id: pid(n),
  groupId: printId,
  groupName: 'Printing',
  title: `Project ${n}`,
  goal: 'Build a laser',
  budgetSource: 'group',
  budgetGroupId: printId,
  budgetName: 'Printing',
  startsOn: '2026-03-01',
  endsOn: '2026-04-01',
  people: 0,
  plannedIncome: '0.00',
  alcohol: false,
  advanceRequested: false,
  status: 'draft',
  requester: ada,
  totals: { planned: '300.00', inPurchases: '0.00', spent: '0.00', left: '300.00' },
  wirefNeeded: true,
  requestMissing: false,
  hasAwarenessConcept: false,
  awarenessAdvised: false,
  settled: false,
  forms: [],
  canEdit: true,
  canSubmit: true,
  canDecide: false,
  canComplete: false,
  canReopen: false,
  canStop: false,
  canDelete: false,
  canAskAdvance: false,
  canAttachConcept: false,
  items: [
    {
      id: itemId,
      position: 1,
      text: 'Laser tube',
      quantity: 1,
      unitPrice: '300.00',
      plannedAmount: '300.00',
      needsOffers: false,
      offersWaived: false,
      offers: [],
      purchases: [],
    },
  ],
  checklist: { complete: true, open: [] },
  history: [],
  createdAt: '2026-02-01T10:00:00Z',
  version: 4,
  ...over,
});

/** A project whose only item needs three offers and has `count` of them. */
export function projectWithOffers(count: number, over: Partial<WorkingGroupProject> = {}): WorkingGroupProject {
  const base = project(1);
  const offers = offerIds
    .slice(0, count)
    .map((id, index) => ({ id, shop: `Shop ${index + 1}`, price: `${600 + index}.00`, hasFile: false }));
  return {
    ...base,
    items: [{ ...base.items[0], unitPrice: '600.00', plannedAmount: '600.00', needsOffers: true, offers }],
    ...over,
  };
}

/** The button of a menu by its tooltip: jsdom gives it no accessible name once the page's stylesheet is loaded. */
export const menuButton = (name: string) =>
  screen
    .getByText(name, { selector: '.cds--tooltip-content' })
    .closest('.cds--popover-container')!
    .querySelector('button')!;
