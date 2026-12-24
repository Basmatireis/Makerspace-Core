import { useState } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SignagePosterWidget, SignageWidget } from '../../api/generated/models';
import { renderRoute } from '../../test/render';
import { defaultPoster, posterError } from './poster';
import { starterBlocks, STARTERS } from './sceneStarters';
import { assetFixture, ids, mockSignage } from './testFixtures';
import { WidgetFields } from './WidgetFields';
import { sceneAssetIds, usesCameraContent } from './widgets';

vi.mock('../auth/auth', () => ({
  useCurrentUser: () => ({ permissions: [], authentication: { reauthenticationRequired: [] } }),
}));

const brand = { name: 'Open Workshop', colors: { primary: '#112233', secondary: '#445566', accent: '#FFCC00' } };
const photo = (word: string) => ({ mediaId: ids.asset, caption: { de: word, en: '' } });

function setup(initial: SignagePosterWidget) {
  const seen = { current: initial };
  function Harness() {
    const [widget, setWidget] = useState<SignageWidget>(initial);
    const onChange = (next: SignageWidget) => {
      setWidget(next);
      seen.current = next as SignagePosterWidget;
    };
    return <WidgetFields widget={widget} assets={[assetFixture()]} templates={[]} machines={[]} onChange={onChange} />;
  }
  mockSignage([]);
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

  it('counts logo and photos as used media, and the livestream as camera content', () => {
    const widget = { ...defaultPoster(brand), logoMediaId: ids.video, photos: [photo('')] };
    const [block] = starterBlocks(
      STARTERS.find(({ id }) => id === 'poster')!,
      { width: 9, height: 16 },
      brand,
    );
    expect(sceneAssetIds({ backgroundAssetId: null, blocks: [{ ...block, widget }] })).toEqual([ids.video, ids.asset]);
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
