import { describe, expect, it } from 'vitest';
import { withFileType } from './financeModel';
import { form, project, purchase } from './financeTestFixtures';
import { conceptHint, formSteps, handInBy, nextForm, transferDay } from './formModel';
import { projectSteps } from './projectModel';
import { nextPurchase, purchaseSteps, stageLabel } from './purchaseModel';
import { currentStep } from './wayModel';

describe('handInBy', () => {
  it('is four weeks after the invoice', () => expect(handInBy('2026-12-20')).toBe('2027-01-17'));
  it('is 15 July at the latest for the business year that ends on 30 June', () => {
    expect(handInBy('2026-06-25')).toBe('2026-07-15');
    expect(handInBy('2026-06-10')).toBe('2026-07-08');
    expect(handInBy('2026-07-01')).toBe('2026-07-29');
  });
});

describe('transferDay', () => {
  it('counts three working days back', () => {
    expect(transferDay('2026-12-10')).toBe('2026-12-07');
    expect(transferDay('2026-12-07')).toBe('2026-12-02');
    expect(transferDay('2026-12-06')).toBe('2026-12-02');
  });
});

describe('conceptHint', () => {
  it('needs a concept from 100 people or with alcohol', () => {
    expect(conceptHint(99, false).advised).toBe(false);
    expect(conceptHint(100, false).advised).toBe(true);
    expect(conceptHint(5, true).advised).toBe(true);
  });
});

describe('the way of a form', () => {
  const at = (over: Parameters<typeof form>[1]) => currentStep(formSteps(form(1, over)));

  it('names what happens now, not what is done afterwards', () => {
    expect(at({})).toMatchObject({ label: 'Sign the form', state: 'now' });
    expect(at({ waitingFor: undefined })).toMatchObject({ label: 'Hand it in at HTU', state: 'now' });
    expect(at({ status: 'sent' })).toMatchObject({ label: 'At HTU', state: 'now' });
    expect(at({ status: 'returned' })).toMatchObject({ label: 'Sent back by HTU', state: 'ask' });
    expect(at({ status: 'declined' })).toMatchObject({ label: 'Declined by HTU', state: 'bad' });
    expect(at({ status: 'done' })).toMatchObject({ label: 'Money arrived', state: 'done' });
  });

  it('has two signatures for an advance, the recipient first', () => {
    const advance = { kind: 'advance', waitingFor: 'recipient' } as const;
    expect(formSteps(form(1, advance)).map((step) => step.state)).toEqual(['done', 'now', 'todo', 'todo', 'todo']);
    expect(formSteps(form(1, { ...advance, waitingFor: 'management' }))[2].state).toBe('now');
  });

  it('offers the next step only to whoever can do it', () => {
    expect(nextForm(form(1))).toMatchObject({ mine: false, text: 'Management signs it.' });
    expect(nextForm(form(1, { canSign: true }))).toMatchObject({ mine: true, action: 'sign' });
    expect(nextForm(form(1, { status: 'sent', canAnswer: true })).action).toBe('answer');
  });
});

describe('the way of a purchase', () => {
  it('ends at the decline', () => {
    const steps = purchaseSteps(purchase(1, { status: 'declined' }));
    expect(steps.map((step) => step.state)).toEqual(['done', 'bad']);
  });

  it('continues with its form', () => {
    const bought = purchase(1, { how: 'self', status: 'bought', form: form(2, { status: 'sent' }) });
    expect(stageLabel(bought)).toBe('At HTU');
    expect(
      purchaseSteps(bought)
        .slice(0, 4)
        .every((step) => step.state === 'done'),
    ).toBe(true);
  });

  it('asks for a project before anything else where HTU wants one', () => {
    const viewer = { personId: purchase(1).requester?.personId, finance: false } as Parameters<typeof nextPurchase>[1];
    const big = purchase(1, { needsProject: true, canEdit: true });
    expect(nextPurchase(big, viewer)).toMatchObject({ mine: true, action: 'project' });
    expect(nextPurchase({ ...big, projectId: '0192f6f8-743e-7c77-a349-cd07c3e8d099' }, viewer).action).toBeUndefined();
  });
});

describe('the way of a project', () => {
  it('leaves out the steps at HTU when none is needed', () => {
    const labels = (over: Parameters<typeof project>[1]) => projectSteps(project(1, over)).map((step) => step.label);
    expect(labels({ wirefNeeded: true })).toContain('HTU approved');
    expect(labels({ wirefNeeded: false })).not.toContain('HTU approved');
  });
});

describe('withFileType', () => {
  const typed = async (bytes: (string | number)[]) =>
    (
      await withFileType(
        new Blob([new Uint8Array(bytes.map((b) => (typeof b === 'string' ? b.charCodeAt(0) : b)))], {
          type: 'application/octet-stream',
        }),
      )
    ).type;

  it('tells the type of a download from its first bytes', async () => {
    expect(await typed([...'%PDF-1.7'])).toBe('application/pdf');
    expect(await typed([0x89, ...'PNG'])).toBe('image/png');
    expect(await typed([0xff, 0xd8, 0xff, 0xe0])).toBe('image/jpeg');
    expect(await typed([...'<html>'])).toBe('application/octet-stream');
  });
});
