import { useQuery } from '@tanstack/react-query';
import type { Material, MaterialType } from '../../../api/generated/models';
import { formatQuantity } from '../components/inventoryShared';
import { materialTypesQuery } from '../inventoryQueries';
import { articleUnitLabel } from '../units';
import {
  articleLevel,
  isBelowCost,
  levelInUse,
  levelsOfArticle,
  normalPriceOf,
  purchaseCostOf,
  usePriceBook,
  type PriceLevel,
} from './prices';

export const BELOW_COST = 'Below purchase cost';

export const articleCount = (count: number) => `${count} ${count === 1 ? 'article' : 'articles'}`;
export const isLow = (material: Material) =>
  material.stockState === 'low_stock' || (material.stockState === 'empty' && material.lowStockThreshold != null);

/** What a group of articles has in stock, or nothing when they are not counted alike. */
export function stockSum(articles: readonly Material[]): string | null {
  const [first] = articles;
  if (!first) return null;
  const label = (article: Material) => articleUnitLabel(article.unit, article.countLabel);
  if (articles.some((article) => label(article) !== label(first))) return null;
  const sum = articles.reduce((total, article) => total + Number(article.quantity), 0);
  return formatQuantity(sum, first.unit, first.countLabel);
}

export const sameLevel = (a: PriceLevel | undefined, b: PriceLevel | undefined) =>
  JSON.stringify(a?.target) === JSON.stringify(b?.target);

/** Types and prices, and what follows from them for the articles of a list. */
export function useArticlePrices() {
  const types = useQuery(materialTypesQuery());
  const { book, canManage, query } = usePriceBook();
  const typeOf = (material: Material): MaterialType | undefined =>
    types.data?.find((type) => type.id === material.materialTypeId);
  const levelsOf = (material: Material): PriceLevel[] => {
    const type = typeOf(material);
    return type ? levelsOfArticle(material, type) : [articleLevel(material)];
  };
  const priceOf = (material: Material) => normalPriceOf(material, typeOf(material), book);
  const levelOf = (material: Material) => (book ? levelInUse(book, levelsOf(material)) : undefined);
  return {
    types: types.data ?? [],
    book,
    canManage,
    pricesFailed: query.isError,
    typeOf,
    levelsOf,
    priceOf,
    levelOf,
    isLoss: (material: Material) => isBelowCost(priceOf(material), purchaseCostOf(material)),
    /** The articles that take their price from a level. */
    sharing: (articles: readonly Material[], level: PriceLevel) =>
      articles.filter((article) => sameLevel(levelOf(article), level)),
  };
}
export type ArticlePrices = ReturnType<typeof useArticlePrices>;
