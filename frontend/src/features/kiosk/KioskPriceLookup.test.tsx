import { http, HttpResponse } from 'msw';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../../app/App';
import { renderRoute } from '../../test/render';
import { server } from '../../test/server';

const members = '0192f6f8-743e-7c77-a349-cd07c3e8a001';
const guests = '0192f6f8-743e-7c77-a349-cd07c3e8a002';
const printing = '0192f6f8-743e-7c77-a349-cd07c3e8a010';

function mockKiosk() {
  let catalogueCalls = 0;
  server.use(
    http.get('*/api/v1/terminal/context', () =>
      HttpResponse.json({
        deviceId: '0192f6f8-743e-7c77-a349-cd07c3e8a940',
        deviceName: 'Entrance',
        allowTapCheckout: false,
        offerSurveysAtCheckout: false,
        kioskResetSeconds: 60,
        checkInMethods: ['password'],
        checkOutMethods: ['password'],
        capabilities: [],
        staffDestination: 'login',
        staffToolsEnabled: false,
        notices: [],
      }),
    ),
    http.get('*/api/v1/terminal/presence', () => HttpResponse.json({ items: [], count: 0 })),
    http.get('*/api/v1/terminal/price-catalogue', () => {
      catalogueCalls += 1;
      return HttpResponse.json({
        groups: [
          { id: members, name: 'Members' },
          { id: guests, name: 'Guests' },
        ],
        processes: [{ id: printing, name: '3D printing' }],
        machines: [
          {
            id: '0192f6f8-743e-7c77-a349-cd07c3e8a020',
            name: 'Prusa CORE One',
            processId: printing,
            rates: [
              { groupId: members, rate: '2' },
              { groupId: guests, rate: '5' },
            ],
          },
        ],
        materials: [
          {
            id: '0192f6f8-743e-7c77-a349-cd07c3e8a030',
            name: 'PLA black',
            category: 'PLA',
            unit: 'g',
            countLabel: null,
            colorName: 'Black',
            colorHex: '#111111',
            processIds: [printing],
            rates: [
              { groupId: members, rate: '0.05' },
              { groupId: guests, rate: '0.08' },
            ],
          },
        ],
      });
    }),
  );
  return { calls: () => catalogueCalls };
}

describe('kiosk price lookup', () => {
  it('opens from the start screen without a login, lists prices as ranges and works out totals per group', async () => {
    const mock = mockKiosk();
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    await user.click(await screen.findByText('Price lookup for machine time and materials'));
    expect(await screen.findByRole('heading', { name: 'What does it cost?' })).toBeInTheDocument();
    // The presence list is for checking in and out only.
    expect(screen.queryByText('Currently here')).not.toBeInTheDocument();

    const row = (await screen.findByText('PLA black')).closest('tr') as HTMLElement;
    expect(within(row).getByText(/0,05.*–.*0,08.*\/ g/)).toBeInTheDocument();

    await user.click(row);
    // 100 g by default: 100 × 0.05 and 100 × 0.08.
    const totals = screen.getByRole('complementary', { name: 'Price calculator' });
    expect(within(totals).getByText('Members').nextSibling).toHaveTextContent(/5,00/);
    expect(within(totals).getByText('Guests').nextSibling).toHaveTextContent(/8,00/);

    // The first key replaces the suggested amount.
    await user.click(within(totals).getByRole('button', { name: '2' }));
    await user.click(within(totals).getByRole('button', { name: '0' }));
    expect(within(totals).getByText('Members').nextSibling).toHaveTextContent(/1,00/);

    await user.click(screen.getByRole('tab', { name: 'Machine time' }));
    await user.click((await screen.findByText('Prusa CORE One')).closest('tr') as HTMLElement);
    expect(within(totals).getByText('Guests').nextSibling).toHaveTextContent(/5,00/);

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: /Check in/ })).toBeInTheDocument();
    expect(mock.calls()).toBe(1);
  });

  it('shows an error instead of an empty table when the prices cannot be loaded', async () => {
    mockKiosk();
    server.use(
      http.get('*/api/v1/terminal/price-catalogue', () =>
        HttpResponse.json(
          { code: 'internal_error', message: 'Internal error', details: {}, requestId: 'r' },
          { status: 500 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderRoute(<App />, '/kiosk');

    await user.click(await screen.findByText('Price lookup for machine time and materials'));
    expect(await screen.findByText('Prices could not be loaded.', undefined, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Inventory prices' })).not.toBeInTheDocument();
    expect(screen.queryByText('Nothing found.')).not.toBeInTheDocument();
  });
});
