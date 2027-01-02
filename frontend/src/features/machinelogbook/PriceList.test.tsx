import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { PermissionId, type PricingGroup } from '../../api/generated/models';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';
import { InventoryPage } from './InventoryPage';
import { material, page, plaType } from './inventoryTestData';
import { machineLogbookPaths } from './shared/paths';
import { ToastProvider } from './shared/toasts';

const auth = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', () => ({ useCurrentUser: () => ({ permissions: auth.permissions }) }));
const shown = vi.hoisted(() => [] as string[]);
vi.mock('../../app/pdf/renderPdf', () => ({
  renderPdf: (url: string) => {
    shown.push(url);
    return Promise.resolve();
  },
}));
const saveBlob = vi.hoisted(() => vi.fn());
vi.mock('../configtransfer/helpers', () => ({ saveBlob }));

const id = (n: number) => `0192f6f8-743e-7c77-a349-cd07c3e7${String(n).padStart(4, '0')}`;
const group = (n: number, name: string, over: Partial<PricingGroup> = {}) =>
  ({
    id: id(n),
    name,
    description: null,
    active: true,
    isDefault: false,
    rules: [],
    version: 1,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...over,
  }) as PricingGroup;

function open(permissions: string[]) {
  auth.permissions = permissions;
  const downloads: string[] = [];
  server.use(
    http.get('*/api/v1/materials', () => HttpResponse.json({ ...page([material()]), totalInventoryValue: '1' })),
    http.get('*/api/v1/material-types', () => HttpResponse.json({ items: [plaType] })),
    http.get('*/api/v1/filament-spools', () => HttpResponse.json(page([]))),
    http.get('*/api/v1/pricing-groups', () =>
      HttpResponse.json({
        items: [
          group(1, 'Internal'),
          group(2, 'Old', { active: false }),
          group(3, 'Institute'),
          group(4, 'Club'),
          group(5, 'External', { isDefault: true }),
        ],
      }),
    ),
    http.get('*/api/v1/price-list.pdf', ({ request }) => {
      downloads.push(new URL(request.url).search);
      return new HttpResponse('%PDF-1.3', { headers: { 'Content-Type': 'application/pdf' } });
    }),
  );
  renderRoute(
    <ToastProvider>
      <InventoryPage />
    </ToastProvider>,
    machineLogbookPaths.inventory('articles'),
  );
  return downloads;
}

const asked = (search: string) => Object.fromEntries(new URL(search, 'http://x').searchParams);

it('offers the price list only to those who may see prices', async () => {
  open([PermissionId.inventoryread]);
  await screen.findByRole('table', { name: 'Articles' });
  expect(screen.queryByRole('button', { name: 'Price list' })).not.toBeInTheDocument();
});

it('previews and downloads the chosen price list', async () => {
  const user = userEvent.setup();
  const downloads = open([PermissionId.inventoryread, PermissionId.pricingread]);
  await user.click(await screen.findByRole('button', { name: 'Price list' }));
  const dialog = within(await screen.findByRole('dialog'));

  // The notice starts with the normal price, which cannot be taken away as the only one.
  const normal = await dialog.findByRole('checkbox', { name: 'External (normal price)' });
  expect(normal).toBeChecked();
  expect(normal).toHaveAttribute('aria-readonly', 'true');
  expect(dialog.queryByRole('checkbox', { name: 'Old' })).not.toBeInTheDocument();
  expect(dialog.getByText('1 article has no normal price.')).toBeInTheDocument();
  await waitFor(() => expect(asked(shown.at(-1)!)).toEqual({ layout: 'notice', language: 'de', groupIds: id(5) }));

  // Three groups fit on the notice.
  await user.click(dialog.getByRole('checkbox', { name: 'Internal' }));
  await user.click(dialog.getByRole('checkbox', { name: 'Institute' }));
  expect(dialog.getByRole('checkbox', { name: 'Club' })).toBeDisabled();
  await user.selectOptions(dialog.getByRole('combobox', { name: 'Language' }), 'English');
  const notice = { layout: 'notice', language: 'en', groupIds: [id(5), id(1), id(3)].join(',') };
  await waitFor(() => expect(asked(shown.at(-1)!)).toEqual(notice));

  // The full list has its own choice and starts with every group.
  await user.click(dialog.getByRole('radio', { name: /Full list/ }));
  const full = { layout: 'full', language: 'en', groupIds: [id(5), id(1), id(3), id(4)].join(',') };
  await waitFor(() => expect(asked(shown.at(-1)!)).toEqual(full));

  await user.click(dialog.getByRole('button', { name: 'Download PDF' }));
  await waitFor(() =>
    expect(saveBlob).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringMatching(/^price-list-\d{4}-\d\d-\d\d\.pdf$/),
    ),
  );
  expect(asked(downloads[0])).toEqual(full);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
