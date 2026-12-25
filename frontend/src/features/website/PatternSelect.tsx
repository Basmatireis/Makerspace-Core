import { Dropdown } from '@carbon/react';
import type { EventDrawing, WebsitePostPattern } from '../../api/generated/models';
import { DRAWING_LABELS, DRAWINGS, drawingUrl } from '../events/drawings';

type GeneralPattern = Exclude<WebsitePostPattern, EventDrawing>;
const GENERAL_LABELS: Record<GeneralPattern, string> = {
  machines: 'All machines',
  materials: 'Materials',
  tools: 'Hand tools',
  parts: 'Gears and parts',
  community: 'Community',
};
const isGeneral = (pattern: WebsitePostPattern): pattern is GeneralPattern => pattern in GENERAL_LABELS;
const images = import.meta.glob<string>('./patterns/*.webp', { eager: true, query: '?url', import: 'default' });
const previewUrl = (pattern: WebsitePostPattern) =>
  isGeneral(pattern) ? images[`./patterns/${pattern}.webp`] : drawingUrl(pattern);

type Entry = { pattern: WebsitePostPattern | null; label: string };
const ENTRIES: Entry[] = [
  { pattern: null, label: 'Automatic, by title' },
  ...(Object.keys(GENERAL_LABELS) as GeneralPattern[]).map((pattern) => ({ pattern, label: GENERAL_LABELS[pattern] })),
  ...DRAWINGS.map((pattern) => ({ pattern, label: DRAWING_LABELS[pattern] })),
];

/** The pattern the website shows for a post without a picture, with a sample in the colour of the post. */
export function PatternSelect({
  value,
  hex,
  readOnly,
  onChange,
}: {
  value: WebsitePostPattern | null;
  /** The colour of the post, missing while the server is to choose one. */
  hex?: string;
  readOnly?: boolean;
  onChange: (pattern: WebsitePostPattern | null) => void;
}) {
  const mask = value && `url("${previewUrl(value)}") center / contain no-repeat`;
  return (
    <>
      <Dropdown<Entry>
        id="post-pattern"
        titleText="Pattern"
        label="Choose a pattern"
        helperText={
          value && !isGeneral(value)
            ? 'All machines, with this one in the colour of the post'
            : 'Shown in the colour of the post while it has no picture'
        }
        items={ENTRIES}
        readOnly={readOnly}
        itemToString={(entry) => entry?.label ?? ''}
        selectedItem={ENTRIES.find((entry) => entry.pattern === value) ?? ENTRIES[0]}
        onChange={({ selectedItem }) => onChange(selectedItem?.pattern ?? null)}
      />
      {mask && (
        // The ground is the one of the website in every theme.
        <div aria-hidden="true" data-pattern={value} style={{ background: '#171131', padding: '1rem' }}>
          <div style={{ height: '6rem', background: hex ?? '#ffffff', mask, WebkitMask: mask }} />
        </div>
      )}
    </>
  );
}
