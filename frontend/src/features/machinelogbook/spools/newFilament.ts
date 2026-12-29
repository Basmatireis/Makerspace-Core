import { blankArticle, type ArticleValues } from '../components/ArticleFields';
import type { DetectedSuggestion } from '../detectedSpools';

/** What a printer reports about a filament, as the start of a new article. */
export const articleFrom = (suggestion: DetectedSuggestion | null): ArticleValues => ({
  ...blankArticle('filament', suggestion?.type?.id ?? ''),
  variant: suggestion?.variant ?? '',
  colorName: suggestion?.colorName ?? '',
  colorHex: suggestion?.colorHex ?? '',
  packageSize: '1000',
});

/** "PLA Basic" of a reading. */
export const suggestedName = (suggestion: DetectedSuggestion) =>
  [suggestion.type?.name, suggestion.variant].filter(Boolean).join(' ');
