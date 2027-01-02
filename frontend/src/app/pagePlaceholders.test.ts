import { describe, expect, it } from 'vitest';
import { settingsGroup, settingsItems } from '../features/settings/settingsCatalog';
import { pagePlaceholder } from './pagePlaceholders';

describe('pagePlaceholder', () => {
  it.each(settingsItems.map((page) => [page.path, page] as const))(
    'matches the settings catalog for %s',
    (path, page) => {
      const group = settingsGroup(page.group);
      expect(pagePlaceholder(path)).toMatchObject({
        title: page.title,
        breadcrumbs: [
          { label: 'Settings', to: '/settings' },
          { label: group.title, to: `/settings#${group.id}` },
        ],
      });
    },
  );

  it('tells a list, one of its records and its own subpages apart', () => {
    expect(pagePlaceholder('/people/').title).toBe('People');
    expect(pagePlaceholder('/people/0198').title).toBe('Person');
    expect(pagePlaceholder('/people/new').title).toBe('Add person');
    expect(pagePlaceholder('/orders/0198/receipt').title).toBe('Receipt');
  });

  it('uses the closest known page for deeper paths', () => {
    expect(pagePlaceholder('/workshop/jobs/runs/0198').title).toBe('Job');
    expect(pagePlaceholder('/settings/roles/0198').title).toBe('Roles & Permissions');
  });

  it('claims no title for a page it does not know', () => {
    expect(pagePlaceholder('/nowhere').title).toBe('');
  });
});
