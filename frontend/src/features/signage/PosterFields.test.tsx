import { useState } from 'react';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SignagePosterWidget, SignageWidget } from '../../api/generated/models';
import { renderRoute } from '../../test/render';
import { defaultPoster, posterError } from './poster';
import { starterBlocks, STARTERS } from './sceneStarters';
import { assetFixture, folderFixture, ids, mockSignage } from './testFixtures';
import { WidgetFields } from './WidgetFields';
import { usesCameraContent } from './widgets';

vi.mock('../auth/auth', () => ({
  useCurrentUser: () => ({ permissions: [], authentication: { reauthenticationRequired: [] } }),
}));

const brand = { name: 'Open Workshop', colors: { primary: '#112233', secondary: '#445566', accent: '#FFCC00' } };
const photo = (word: string) => ({ mediaId: ids.asset, caption: { de: word, en: '' } });

function setup(
  initial: SignagePosterWidget,
  content: Parameters<typeof mockSignage>[1] = {},
  assets = [assetFixture()],
) {
  const seen = { current: initial };
  function Harness() {
    const [widget, setWidget] = useState<SignageWidget>(initial);
    const onChange = (next: SignageWidget) => {
      setWidget(next);
      seen.current = next as SignagePosterWidget;
    };
    return <WidgetFields widget={widget} assets={assets} machines={[]} onChange={onChange} />;
  }
  mockSignage([], content);
  renderRoute(<Harness />);
  return seen;
}

describe('Poster fields', () => {
  it('orders, removes and adds scenes', async () => {
    const seen = setup(defaultPoster(brand));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Move Livestream up' }));
    await user.click(screen.getByRole('button', { name: 'Remove Timelapse' }));
    await user.selectOptions(screen.getByLabelText('Add scene'), 'machines');
    expect(seen.current.scenes.map(({ kind }) => kind)).toEqual(['live', 'machines', 'photos', 'calendar', 'machines']);
    expect(posterError(seen.current)).toBeNull();
  });

  it('offers texts only in the languages the poster uses and keeps the others', async () => {
    const seen = setup(defaultPoster(brand));
    expect(screen.getByLabelText('Calendar title (English)')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByLabelText('German'));
    expect(screen.queryByLabelText('Calendar title (English)')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Calendar title (German)'), { target: { value: 'Termine' } });
    expect(seen.current.texts.calendarTitle).toEqual({ de: 'Termine', en: 'Drop in.' });
  });

  it('asks how long a language stays only when the poster shows both', async () => {
    const seen = setup(defaultPoster(brand));
    fireEvent.change(screen.getByLabelText('Seconds per language'), { target: { value: '60' } });
    expect(seen.current.languageSeconds).toBe(60);
    await userEvent.setup().click(screen.getByLabelText('English'));
    expect(screen.queryByLabelText('Seconds per language')).not.toBeInTheDocument();
  });

  it('edits the word of a photo and explains what is not saved', () => {
    const seen = setup({ ...defaultPoster(brand), photos: [photo('Nähen.')] });
    fireEvent.change(screen.getByLabelText('Word (English)'), { target: { value: 'Sew.' } });
    expect(seen.current.photos[0].caption).toEqual({ de: 'Nähen.', en: 'Sew.' });
    fireEvent.change(screen.getByLabelText('Address in the QR code (optional)'), {
      target: { value: 'http://makerspace.example' },
    });
    expect(screen.getByText('The QR code needs an https:// address without credentials.')).toBeInTheDocument();
  });

  it('takes the photos from a folder and goes back to single ones', async () => {
    const start = { ...defaultPoster(brand), photos: [photo('Nähen.')] };
    const seen = setup(start, { assets: [assetFixture({ folderId: ids.folder })], folders: [folderFixture()] });
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'From a folder' }));
    await user.click(await screen.findByRole('combobox', { name: 'Folder' }));
    await user.click(await screen.findByRole('option', { name: 'Open lab' }));
    expect(seen.current).toEqual({ ...start, photoFolderId: ids.folder, photos: [] });
    expect(posterError(seen.current)).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Pictures of the folder' })).getAllByRole('listitem')).toHaveLength(
      1,
    );
    await user.click(screen.getByRole('radio', { name: 'Single pictures' }));
    // The server takes a folder only with an id, so the field is gone, not empty.
    expect(seen.current).toEqual({ ...start, photos: [] });
  });

  it('starts the word of a photo with its caption in Media', async () => {
    const picture = assetFixture({ caption: { de: 'Sticken.', en: 'Stitch.' } });
    const seen = setup(defaultPoster(brand), { assets: [picture] }, [picture]);
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: /Choose picture/ })[0]);
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /^poster.png/ }));
    await user.click(screen.getByRole('button', { name: /^Use/ }));
    expect(seen.current.photos).toEqual([{ mediaId: ids.asset, caption: { de: 'Sticken.', en: 'Stitch.' } }]);
  });

  it('asks for the dark hours only when they are scheduled', async () => {
    const seen = setup(defaultPoster(brand));
    fireEvent.change(screen.getByLabelText('Dark from'), { target: { value: '18:30' } });
    expect(seen.current.darkFrom).toBe('18:30');
    await userEvent.setup().click(screen.getByLabelText('Always light'));
    expect(screen.queryByLabelText('Dark from')).not.toBeInTheDocument();
  });
});

describe('poster settings', () => {
  it('starts with the makerspace as brand and is valid', () => {
    const poster = defaultPoster(brand);
    expect(poster).toMatchObject({ name: 'Open Workshop', colors: { accent: '#ffcc00' } });
    expect(posterError(poster)).toBeNull();
  });

  it.each([
    ['name', { name: ' ' }],
    ['scenes', { scenes: [] }],
    ['seconds', { scenes: [{ kind: 'live' as const, seconds: 4 }] }],
    ['dark hours', { darkFrom: '08:00' }],
    ['address', { qrUrl: 'https://user:secret@makerspace.example' }],
    ['photo word', { photos: [photo('a'.repeat(81))] }],
  ])('rejects an invalid %s', (_name, patch) => {
    expect(posterError({ ...defaultPoster(brand), ...patch })).not.toBeNull();
  });

  it('counts the livestream as camera content', () => {
    const widget = defaultPoster(brand);
    expect(usesCameraContent(widget)).toBe(true);
    expect(usesCameraContent({ ...widget, scenes: [{ kind: 'photos', seconds: 10 }] })).toBe(false);
  });

  it('fills the whole screen when a screen starts from the poster', () => {
    const blocks = starterBlocks(
      STARTERS.find(({ id }) => id === 'poster')!,
      { width: 9, height: 16 },
      brand,
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      x: 0,
      y: 0,
      w: 1080,
      h: 1920,
      widget: { type: 'poster', name: 'Open Workshop' },
    });
  });
});
