import { pricingGroups, type CatalogItem } from './mockData';

/** What the material picker hands back: an article of the stock, or material the recipient brought. */
export type PickedMaterial =
  { kind: 'stock'; item: CatalogItem } | { kind: 'own'; label: string; category: string | null };

const rateFormat = new Intl.NumberFormat('en-IE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
});

const quantityFormat = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 2 });

/** The sale price per unit over the pricing groups: one rate, or the lowest and highest (as in the app). */
export function priceRange(item: CatalogItem) {
  const rates = pricingGroups.map((group) => item.rate * group.factor);
  const low = Math.min(...rates);
  const high = Math.max(...rates);
  return low === high
    ? `${rateFormat.format(low)} / ${item.unit}`
    : `${rateFormat.format(low)}–${rateFormat.format(high)} / ${item.unit}`;
}

export function stockText(item: Pick<CatalogItem, 'stock' | 'unit'>) {
  return `${quantityFormat.format(item.stock)} ${item.unit}`;
}
