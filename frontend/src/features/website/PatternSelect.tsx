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

/** A pattern in the colour of the post, on the ground it has on the website in every theme. */
export function PatternSample({ pattern, hex }: { pattern: WebsitePostPattern; hex: string }) {
  const mask = `url("${previewUrl(pattern)}") center / contain no-repeat`;
  return (
    <div aria-hidden="true" className="ws-pattern" data-pattern={pattern}>
      <div style={{ background: hex, mask, WebkitMask: mask }} />
    </div>
  );
}

/** The pattern the website shows for a post without a picture. */
export function PatternSelect({
  value,
  readOnly,
  onChange,
}: {
  value: WebsitePostPattern | null;
  readOnly?: boolean;
  onChange: (pattern: WebsitePostPattern | null) => void;
}) {
  return (
    <Dropdown<Entry>
      id="post-pattern"
      titleText="Pattern"
      label="Choose a pattern"
      helperText={
        value && !isGeneral(value) ? 'All machines, with this one in the colour of the post' : 'Shown without a picture'
      }
      items={ENTRIES}
      readOnly={readOnly}
      itemToString={(entry) => entry?.label ?? ''}
      selectedItem={ENTRIES.find((entry) => entry.pattern === value) ?? ENTRIES[0]}
      onChange={({ selectedItem }) => onChange(selectedItem?.pattern ?? null)}
    />
  );
}
