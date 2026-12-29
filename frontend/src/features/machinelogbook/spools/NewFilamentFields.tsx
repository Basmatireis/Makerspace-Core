import { useState } from 'react';
import { TextInput } from '@carbon/react';
import { useFormContext } from 'react-hook-form';
import { ArticleFields, blankArticle, type ArticleValues, type WithArticle } from '../components/ArticleFields';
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

/**
 * A new filament article. When the printer said what it is, only the name of the colour is missing; everything else can
 * still be changed. Render inside a FormProvider whose values include `article`.
 */
export function NewFilamentFields({
  suggestion,
  reportedColorHex,
}: {
  suggestion: DetectedSuggestion | null;
  reportedColorHex?: string | null;
}) {
  const [all, setAll] = useState(!suggestion?.type);
  const {
    register,
    formState: { errors },
  } = useFormContext<WithArticle>();
  if (all || !suggestion?.type)
    return <ArticleFields kind="filament" idPrefix="new-filament" reportedColorHex={reportedColorHex} />;
  return (
    <>
      <TextInput
        id="new-filament-colour"
        labelText={`Name of the colour, for a new ${suggestedName(suggestion)}`}
        placeholder="Such as Signal Red"
        helperText={`Shares the price of ${suggestion.type.name}.`}
        autoComplete="off"
        maxLength={80}
        invalid={Boolean(errors.article?.colorName)}
        invalidText={errors.article?.colorName?.message}
        {...register('article.colorName', { validate: (value) => Boolean(value.trim()) || 'Enter a colour.' })}
      />
      <button type="button" className="cds--link" onClick={() => setAll(true)}>
        Manufacturer and more
      </button>
    </>
  );
}
