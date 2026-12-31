import { useState } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../test/render';
import { PersonPicker, type PickerItem } from './PersonPicker';

const hoisted = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock('../auth/auth', async (original) => ({
  ...(await original<typeof import('../auth/auth')>()),
  useCurrentUser: () => ({ permissions: hoisted.permissions }),
}));

type Party = PickerItem & { id: string };
const people: Party[] = [
  { id: 'clara', displayName: 'Clara Bauer', checkedInAt: '2026-12-31T13:20:00Z' },
  { id: 'jonas', displayName: 'Jonas Bauer', email: 'jonas@example.test', profileImageUrl: '/jonas.jpg' },
  { id: 'lena-1', displayName: 'Lena Huber', sharesName: true, email: 'lena.huber@example.test' },
  { id: 'lena-2', displayName: 'Lena Huber', sharesName: true, email: 'huber.lena@example.test' },
  { id: 'bo', displayName: 'Bo Li' },
  { id: 'lisa', displayName: 'Lisa Lindner' },
];

const search = vi.fn(async (params: { search?: string; checkedIn?: boolean }) => ({
  items: people.filter(
    (person) =>
      (!params.checkedIn || person.checkedInAt) &&
      `${person.displayName} ${person.email ?? ''}`.toLowerCase().includes(params.search ?? ''),
  ),
}));
const source = { queryKey: ['people'], search, itemKey: (person: Party) => person.id };

function Field() {
  const [value, setValue] = useState<Party | null>(null);
  return (
    <>
      <PersonPicker<Party> id="person" titleText="Person" source={source} value={value} onChange={setValue} />
      <output>{value?.id ?? 'none'}</output>
    </>
  );
}

const open = async () => {
  const user = userEvent.setup();
  renderRoute(<Field />);
  const field = screen.getByRole('combobox', { name: 'Person' });
  await user.click(field);
  return { user, field };
};
const names = () => screen.getAllByRole('option').map((option) => option.textContent);

describe('PersonPicker', () => {
  beforeEach(() => {
    search.mockClear();
    hoisted.permissions = ['attendance.read'];
  });

  it('offers only the people who are here before anybody types, and marks them', async () => {
    await open();
    expect(await screen.findByRole('option', { name: /Clara Bauer.*Here since/ })).toBeInTheDocument();
    expect(names()).toHaveLength(2);
    expect(names()[0]).toBe('Type 3 letters to find everybody else');
  });

  it('does not ask who is here without the right to see it', async () => {
    hoisted.permissions = [];
    await open();
    expect(names()).toEqual(['Type 3 letters to search']);
    expect(search).not.toHaveBeenCalled();
  });

  it('searches everybody from three letters on, people who are here first', async () => {
    const { user, field } = await open();
    await user.type(field, 'bau');
    const jonas = await screen.findByRole('option', { name: /Jonas Bauer/ });
    // Photo and address stand with everybody, not only where a name exists twice.
    expect(jonas).toHaveTextContent('jonas@example.test');
    expect(jonas.querySelector('img')).toHaveAttribute('src', '/jonas.jpg');
    expect(names()[0]).toContain('Clara Bauer');
    expect(names()).toHaveLength(2);
  });

  it('finds a whole name of two letters, not every name that contains them', async () => {
    const { user, field } = await open();
    await user.type(field, 'li');
    expect(await screen.findByRole('option', { name: 'Bo Li' })).toBeInTheDocument();
    expect(names()).toEqual(['Bo Li']);
  });

  it('tells people with the same name apart, also after the choice', async () => {
    const { user, field } = await open();
    await user.type(field, 'huber');
    await user.click(await screen.findByRole('option', { name: /huber\.lena@example\.test/ }));
    expect(screen.getByRole('status')).toHaveTextContent('lena-2');
    expect(field).toHaveValue('Lena Huber · huber.lena@example.test');
  });

  it('says when nobody was found', async () => {
    const { user, field } = await open();
    await user.type(field, 'xyz');
    await waitFor(() => expect(names()).toEqual(['Nobody found']));
  });

  it('offers suggestions at once, and only them where nobody else can be chosen', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    renderRoute(
      <PersonPicker<Party>
        id="member"
        titleText="Member"
        source={{ ...source, withoutPresent: true }}
        suggestions={people.slice(2, 4)}
        onlySuggestions
        // A new object on every render, as callers often pass it, is not a new choice.
        value={{ ...people[0] }}
        onChange={changed}
      />,
    );
    await user.click(screen.getByRole('combobox', { name: 'Member' }));
    expect(names()).toHaveLength(3);
    await user.click(screen.getByRole('option', { name: /huber\.lena@example\.test/ }));
    expect(changed.mock.calls).toEqual([[people[3]]]);
    expect(search).not.toHaveBeenCalled();
  });

  it('is empty and ready for the next person after each choice when several are added', async () => {
    const user = userEvent.setup();
    const added: string[] = [];
    renderRoute(
      <PersonPicker<Party>
        id="add"
        titleText="Add"
        source={source}
        clearOnPick
        value={null}
        onChange={(person) => person && added.push(person.id)}
      />,
    );
    for (const text of ['jonas', 'lisa']) {
      await user.type(screen.getByRole('combobox', { name: 'Add' }), text);
      await user.click(await screen.findByRole('option', { name: new RegExp(text, 'i') }));
      await waitFor(() => expect(screen.getByRole('combobox', { name: 'Add' })).toHaveValue(''));
      expect(screen.getByRole('combobox', { name: 'Add' })).toHaveFocus();
    }
    expect(added).toEqual(['jonas', 'lisa']);
  });
});
