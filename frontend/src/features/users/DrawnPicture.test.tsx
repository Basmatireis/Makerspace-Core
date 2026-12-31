import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PersonAvatar } from './PersonAvatar';
import { PersonPhoto } from './PersonPhoto';

const id = (index: number) => `019b7000-0000-7000-8000-${index.toString(16).padStart(12, '0')}`;
const pictureOf = (personId: string) => {
  const { container, unmount } = render(<PersonPhoto person={{}} personId={personId} />);
  const picture = container.querySelector('svg')?.innerHTML;
  unmount();
  return picture;
};

describe('drawn pictures', () => {
  it('uses all six about equally often, and always the same for one person', () => {
    const counts = new Map<string | undefined, number>();
    for (let index = 0; index < 600; index++) {
      const picture = pictureOf(id(index));
      counts.set(picture, (counts.get(picture) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    expect(Math.min(...counts.values())).toBeGreaterThan(50);
    expect(pictureOf(id(7))).toBe(pictureOf(id(7)));
  });

  it('gives way to the profile image', () => {
    const { container } = render(<PersonPhoto person={{ profileImageUrl: '/ada.jpg' }} personId={id(1)} />);
    expect(container.querySelector('img')).toHaveAttribute('src', '/ada.jpg');
    expect(container.querySelector('svg')).toBeNull();
  });

  it('still says that there is no profile image, unless the name stands beside it', () => {
    const { container, rerender } = render(<PersonAvatar personId={id(1)} name="Ada Lovelace" />);
    expect(screen.getByRole('img', { name: 'Ada Lovelace has no profile image' })).toBeInTheDocument();
    rerender(<PersonAvatar personId={id(1)} name="Ada Lovelace" decorative />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
