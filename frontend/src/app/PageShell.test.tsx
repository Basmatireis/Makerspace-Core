import { Button, Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderRoute } from '../test/render';
import { PageHeaderSlot } from './pageHeaderSlot';
import { PageShell } from './PageShell';

describe('PageShell', () => {
  it('renders the canonical header, content, breadcrumbs, and actions', async () => {
    const { container } = renderRoute(
      <PageShell
        title="Person details"
        breadcrumbs={[{ label: 'Directory', to: '/people' }]}
        actions={<Button>Edit</Button>}
        width="wide"
      >
        <p>Page body</p>
      </PageShell>,
      '/people/person-1',
    );

    const shell = container.querySelector('[data-page-shell]');
    expect(shell).toHaveAttribute('data-page-width', 'wide');
    expect(shell).toHaveClass('page-shell--wide');
    expect(screen.getByRole('heading', { name: 'Person details', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Directory' })).toHaveAttribute('href', '/people');
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(container.querySelector('.page-shell__content')).toHaveTextContent('Page body');
    await waitFor(() => expect(document.title).toBe('Person details · HTU Graz Makerspace'));
  });

  it('shows no breadcrumb without a parent page and at most the two nearest ones', () => {
    const { unmount } = renderRoute(<PageShell title="Dashboard">Page body</PageShell>);
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
    unmount();

    const breadcrumbs = ['Settings', 'Data', 'Requests'].map((label) => ({ label, to: `/${label}` }));
    renderRoute(
      <PageShell title="Data request" breadcrumbs={breadcrumbs}>
        Page body
      </PageShell>,
    );
    const links = within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Data', 'Requests']);
  });

  it('puts title, tabs and actions into the application header and leaves only the content on the page', () => {
    const slot = document.body.appendChild(document.createElement('div'));
    const { container, unmount } = renderRoute(
      <PageHeaderSlot value={slot}>
        <Tabs>
          <PageShell
            title="Machine"
            actions={<Button>Edit</Button>}
            tabs={
              <TabList aria-label="Machine sections">
                <Tab>Overview</Tab>
              </TabList>
            }
          >
            Page body
          </PageShell>
        </Tabs>
      </PageHeaderSlot>,
    );
    const header = within(slot);
    expect(header.getByRole('heading', { name: 'Machine', level: 1 })).toBeInTheDocument();
    expect(header.getByRole('tablist', { name: 'Machine sections' })).toBeInTheDocument();
    expect(header.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(container).toHaveTextContent('Page body');
    expect(container).not.toHaveTextContent('Machine');
    unmount();
    expect(slot).toBeEmptyDOMElement();
    slot.remove();
  });

  it('keeps the Carbon tab list in the header and tab panels in page content', () => {
    const { container } = renderRoute(
      <Tabs>
        <PageShell
          title="Tabbed page"
          tabs={
            <TabList aria-label="Page sections">
              <Tab>Overview</Tab>
              <Tab>Access</Tab>
            </TabList>
          }
        >
          <TabPanels>
            <TabPanel>Overview content</TabPanel>
            <TabPanel>Access content</TabPanel>
          </TabPanels>
        </PageShell>
      </Tabs>,
    );

    const header = screen.getByRole('banner');
    expect(within(header).getByRole('tablist', { name: 'Page sections' })).toBeInTheDocument();
    expect(header).not.toHaveTextContent('Overview content');
    expect(container.querySelector('.page-shell__content')).toHaveTextContent('Overview content');
  });

  it.each(['standard', 'wide', 'fluid'] as const)('exposes the %s width variant', (width) => {
    const { container } = renderRoute(
      <PageShell title="Width test" width={width}>
        Body
      </PageShell>,
    );
    expect(container.querySelector('[data-page-shell]')).toHaveClass(`page-shell--${width}`);
  });
});
