import { updateMaterial } from '../../../api/generated/inventory/inventory';
import type { Material } from '../../../api/generated/models';
import { decimalNumber } from '../../../app/decimalInput';
import { articleBody, articleValuesOf, type ArticleValues } from '../components/ArticleFields';
import { useArticlePermissions } from '../components/articleActions';
import { isFilament } from '../components/inventoryShared';
import { formatMoney } from '../shared/format';
import { spoolErrorMessage, useRefreshInventory } from '../spoolData';
import { articleUnitLabel } from '../units';
import { PropertyLine } from './PropertyLine';

const amountProblem = (text: string) => {
  if (!text) return null;
  const value = decimalNumber(text);
  return value === null || value < 0 ? 'Enter a number, e.g. 500' : null;
};
const longerThan = (limit: number) => (text: string) =>
  text.length > limit ? `At most ${limit} characters` : null;

/** What is written on an article. Everything that changes now and then is changed here; the rest under "Edit article". */
export function ArticleDetails({ article }: { article: Material }) {
  const { manage } = useArticlePermissions();
  const refresh = useRefreshInventory();
  const values = articleValuesOf(article);
  const unit = articleUnitLabel(article.unit, article.countLabel);
  const save = (field: keyof ArticleValues) =>
    manage
      ? async (text: string) => {
          try {
            await updateMaterial(article.id, {
              ...articleBody({ ...values, [field]: text }, article.kind),
              active: article.active,
              expectedVersion: article.version,
            });
          } catch (error) {
            throw new Error(spoolErrorMessage(error), { cause: error });
          } finally {
            await refresh();
          }
        }
      : undefined;
  const line = (field: keyof ArticleValues, label: string, limit: number) => (
    <PropertyLine
      id={`article-${field}`}
      label={label}
      value={values[field]}
      empty={manage ? 'Add' : '—'}
      validate={longerThan(limit)}
      onSave={save(field)}
    />
  );
  const amount = (field: keyof ArticleValues, label: string) => (
    <PropertyLine
      id={`article-${field}`}
      label={label}
      numeric
      value={values[field]}
      suffix={unit}
      empty={manage ? 'Add' : '—'}
      validate={amountProblem}
      onSave={save(field)}
    />
  );
  const fixed = (label: string, value: string) => (
    <div className="inv-line inv-line--fixed">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
  return (
    <div className="inv-lines">
      {line('location', 'Location', 200)}
      {amount('threshold', 'Minimum')}
      {amount('packageSize', isFilament(article) ? 'Filament on a new spool' : 'Package')}
      {line('manufacturer', 'Manufacturer', 150)}
      {line('notes', 'Note', 2000)}
      {fixed('Category', [article.materialTypeName, article.variant].filter(Boolean).join(', '))}
      {article.colorName && fixed('Colour', article.colorName)}
      {fixed('Stock value', formatMoney(article.inventoryValue))}
    </div>
  );
}
