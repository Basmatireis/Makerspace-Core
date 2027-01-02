import { useState, type RefObject } from 'react';
import { IconButton } from '@carbon/react';
// By its own path: an icon from the package's index would land in the first load of the app.
import Png from '@carbon/icons-react/es/Png.js';
import { useNotify } from '../../app/toasts';
import { dayMonthLabel } from './period';
import { dimension } from './compute';
import { saveFile, slug } from './files';
import { shotOf } from './report/picture';
import { useStats } from './store';

/** Saves the chart as a picture: the same selection, the same colours, and the period and filters it shows. */
export function PngButton({ of, title, when }: { of: RefObject<HTMLElement | null>; title: string; when?: string }) {
  const [busy, setBusy] = useState(false);
  const { data, range, filter } = useStats();
  const notify = useNotify();
  const full = (day: string) => `${dayMonthLabel(day)} ${day.slice(0, 4)}`;
  const note = [
    when ?? `${full(range.from)} – ${full(range.to)}`,
    ...Object.entries(filter).flatMap(([key, ids]) => ids.map((id) => dimension(key).name(id, data))),
  ]
    .filter(Boolean)
    .join(', ');
  const save = async () => {
    if (!of.current) return;
    setBusy(true);
    try {
      const { blob } = await shotOf(of.current, note);
      saveFile(`${when ? slug(`${when} ${title}`) : `${slug(title)}-${range.from}-${range.to}`}.png`, blob);
    } catch {
      notify({ kind: 'error', title: 'Not downloaded' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <IconButton
      kind="ghost"
      size="md"
      align="bottom-end"
      label="Download as PNG"
      disabled={busy}
      wrapperClasses="st-png"
      onClick={() => void save()}
    >
      <Png />
    </IconButton>
  );
}
