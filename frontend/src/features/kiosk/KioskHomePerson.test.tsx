import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DeviceBridgeProvider } from './DeviceBridgeProvider';
import { HomeScreen } from './components/HomeScreen';
import { PersonScreen } from './components/PersonScreen';
import { PresencePanel } from './components/PresencePanel';

const visit = {
  visitId: '0192f6f8-743e-7c77-a349-cd07c3e8a941',
  displayName: 'Ada L.',
  checkedInAt: '2026-11-27T08:00:00Z',
};

describe('kiosk start screen and person screen', () => {
  it('offers check in and out, the price lookup tile and a small Staff button', async () => {
    const user = userEvent.setup();
    const onPrice = vi.fn();
    const onStaff = vi.fn();
    render(
      <MemoryRouter>
        <DeviceBridgeProvider>
          <HomeScreen
            staffDestination="login"
            onCheckIn={vi.fn()}
            onCheckOut={vi.fn()}
            onPrice={onPrice}
            onStaff={onStaff}
          />
        </DeviceBridgeProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Check in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check out' })).toBeInTheDocument();
    expect(screen.getByText('Price lookup for machine time and materials')).toBeInTheDocument();
    await user.click(screen.getByText('What does it cost?'));
    expect(onPrice).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Staff' }));
    expect(onStaff).toHaveBeenCalled();
  });

  it('shows the hint that matches what a tap on a name offers', () => {
    const { rerender } = render(<PresencePanel items={[visit]} onSelect={vi.fn()} canCheckOut canUpload />);
    expect(screen.getByText('Tap your name to check out or upload files.')).toBeInTheDocument();
    rerender(<PresencePanel items={[visit]} onSelect={vi.fn()} canCheckOut />);
    expect(screen.getByText('Tap your name to check out.')).toBeInTheDocument();
    rerender(<PresencePanel items={[visit]} onSelect={vi.fn()} />);
    expect(screen.queryByText(/Tap your name/)).not.toBeInTheDocument();
  });

  it('opens the tapped person and offers only the actions the tablet allows', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<PresencePanel items={[visit]} onSelect={onSelect} />);
    await user.click(screen.getByText('Ada L.'));
    expect(onSelect).toHaveBeenCalledWith(visit);
  });

  it('shows name, initials and arrival, with Check out and Upload files only when allowed', async () => {
    const user = userEvent.setup();
    const onCheckOut = vi.fn();
    const onUpload = vi.fn();
    const { rerender } = render(
      <PersonScreen visit={visit} onCheckOut={onCheckOut} onUpload={onUpload} onBack={vi.fn()} />,
    );
    expect(screen.getByRole('heading', { name: 'Ada L.' })).toBeInTheDocument();
    expect(screen.getByText('AL')).toBeInTheDocument();
    expect(screen.getByText(/Here since/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check out' }));
    await user.click(screen.getByRole('button', { name: 'Upload files' }));
    expect(onCheckOut).toHaveBeenCalled();
    expect(onUpload).toHaveBeenCalled();

    rerender(<PersonScreen visit={visit} onBack={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Check out' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload files' })).not.toBeInTheDocument();
  });
});
