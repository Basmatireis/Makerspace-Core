import type { EventDrawing, WebsitePostPattern } from '../../api/generated/models';
import { DRAWING_LABELS, DRAWINGS } from '../events/drawings';

type GeneralPattern = Exclude<WebsitePostPattern, EventDrawing>;
const GENERAL_LABELS: Record<GeneralPattern, string> = {
  machines: 'All machines',
  materials: 'Materials',
  tools: 'Hand tools',
  parts: 'Gears and parts',
  community: 'Community',
};
export const GENERAL_PATTERNS = Object.keys(GENERAL_LABELS) as GeneralPattern[];
export const MACHINE_PATTERNS: readonly WebsitePostPattern[] = DRAWINGS;
export const isGeneral = (pattern: WebsitePostPattern): pattern is GeneralPattern => pattern in GENERAL_LABELS;

export const patternLabel = (pattern: WebsitePostPattern | null) =>
  pattern === null ? 'Automatic, by title' : isGeneral(pattern) ? GENERAL_LABELS[pattern] : DRAWING_LABELS[pattern];
export const patternHint = (pattern: WebsitePostPattern | null) =>
  pattern === null
    ? 'The website picks a pattern that fits the title. This is an example.'
    : isGeneral(pattern)
      ? 'Some of them in the colour of the article.'
      : 'All machines, with this one in the colour of the article.';
