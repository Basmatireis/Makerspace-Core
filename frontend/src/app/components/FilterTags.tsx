import { DismissibleTag } from '@carbon/react';
import { appliedFilters, type FilterCategory, type FilterValues } from '../BatchFilter';

/** The applied filters of a list as removable tags, for the start of its toolbar. Nothing without one. */
export function FilterTags({
  categories,
  values,
  onChange,
}: {
  categories: FilterCategory[];
  values: Partial<FilterValues>;
  onChange: (values: FilterValues) => void;
}) {
  const tags = appliedFilters(categories, values);
  if (tags.length === 0) return null;
  return (
    <div className="filter-tags" role="group" aria-label="Applied filters">
      {tags.map(({ id, text, without }) => (
        <DismissibleTag
          key={id}
          type="gray"
          size="md"
          text={text}
          title={`Remove ${text}`}
          dismissTooltipLabel={`Remove ${text}`}
          onClose={() => onChange(without)}
        />
      ))}
    </div>
  );
}
