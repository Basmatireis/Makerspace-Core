import type {
  Material,
  MaterialPrice,
  MaterialType,
  MaterialUnit,
  PricingGroup,
  PricingRule,
  Process,
  RunMeasureKey,
} from '../../api/generated/models';
import { unitFactor } from '../machinelogbook/units';
import { measureRateLabel, unitText } from '../machinelogbook/processConfig';

export type RateSection = 'machine' | 'measure' | 'material' | 'article';

/** The groups of rows of the rates table, in order. */
export const RATE_SECTIONS: { id: RateSection; title: string }[] = [
  { id: 'machine', title: 'Machine time · per hour' },
  { id: 'measure', title: 'Measures · per block' },
  { id: 'material', title: 'Materials used on machines · per unit' },
  { id: 'article', title: 'Articles sold from stock · per unit' },
];

/** One row of the rates matrix: something that has a price per pricing group. */
export type RateSelector = {
  key: string;
  section: RateSection;
  label: string;
  description: string;
  unit: string;
  kind: PricingRule['kind'];
  processId?: string;
  materialTypeId?: string;
  /** Variant rows only: the variant this row prices; its rate falls back to the type row's rate. */
  materialTypeVariantId?: string;
  /** Rows of variants and articles: the key of the row of the type or category they are nested under. */
  parentKey?: string;
  /** Variant rows only: the name of that type. */
  parentLabel?: string;
  materialId?: string;
  measure?: RunMeasureKey;
  /** Articles only: the prices the article has now, per group (own price or the price of its category). */
  prices?: MaterialPrice[];
  /** What the articles of a material row were bought for. */
  cost?: PurchaseCost;
};

/** The purchase cost of some articles, per unit of the rate. Stock entered without a price has none. */
export type PurchaseCost = { min: number; max: number; known: number; articles: number };

function purchaseCost(articles: Material[], unit: MaterialUnit): PurchaseCost | undefined {
  if (articles.length === 0) return undefined;
  const costs = articles
    .map((article) => (Number(article.averageUnitCost) * unitFactor(unit)) / unitFactor(article.unit))
    .filter((cost) => cost > 0);
  return { min: Math.min(...costs), max: Math.max(...costs), known: costs.length, articles: articles.length };
}

export function rateSelectors(
  processes: Process[],
  materialTypes: MaterialType[],
  articles: Material[] = [],
): RateSelector[] {
  const machines = processes
    .filter((process) => process.active)
    .flatMap((process): RateSelector[] => [
      {
        key: `runtime-${process.id}`,
        section: 'machine',
        label: `${process.name} runtime`,
        description: 'Per hour of machine time',
        unit: '€/h',
        kind: 'machine_runtime',
        processId: process.id,
      },
      ...process.measures.map((measure): RateSelector => ({
        key: `measure-${process.id}-${measure.key}`,
        section: 'measure',
        label: `${process.name} · ${measure.label}`,
        description: `Per block of ${measure.blockSize} ${measure.unit}`,
        unit: measureRateLabel(measure),
        kind: 'machine_measure',
        processId: process.id,
        measure: measure.key,
      })),
    ]);
  const activeArticles = articles.filter((article) => article.active);
  const variantRows = (type: MaterialType, section: RateSection): RateSelector[] =>
    (type.variants ?? []).map((variant) => ({
      key: `material-${type.id}-${variant.id}`,
      section,
      label: variant.name,
      description: `Variant of ${type.name}`,
      unit: `€/${unitText(type.unit)}`,
      kind: 'material',
      materialTypeId: type.id,
      materialTypeVariantId: variant.id,
      parentKey: `material-${type.id}`,
      parentLabel: type.name,
      cost: purchaseCost(
        activeArticles.filter((article) => article.variantId === variant.id),
        type.unit,
      ),
    }));
  // Types used on machines, with their variants.
  const materials = materialTypes
    .filter((type) => type.active && type.machineUse)
    .flatMap((type): RateSelector[] => {
      const unit = `€/${unitText(type.unit as MaterialUnit)}`;
      return [
        {
          key: `material-${type.id}`,
          section: 'material',
          label: type.name,
          description: `Per ${unitText(type.unit as MaterialUnit)} of material`,
          unit,
          kind: 'material',
          materialTypeId: type.id,
          cost: purchaseCost(
            activeArticles.filter((article) => article.materialTypeId === type.id),
            type.unit,
          ),
        },
        ...variantRows(type, 'material'),
      ];
    });
  // What is only sold: a price for the category, and one for each article that differs from it. Articles of types used on
  // machines sell at the rate above.
  const stock = materialTypes
    .filter((type) => !type.machineUse)
    .flatMap((type): RateSelector[] => {
      const own = activeArticles
        .filter((article) => article.materialTypeId === type.id)
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
      const key = `material-${type.id}`;
      const category: RateSelector[] = [
        {
          key,
          section: 'article',
          label: type.name,
          description: `${own.length} ${own.length === 1 ? 'article' : 'articles'}`,
          unit: `€/${unitText(type.unit)}`,
          kind: 'material',
          materialTypeId: type.id,
          cost: purchaseCost(own, type.unit),
        },
        ...variantRows(type, 'article'),
      ];
      return [
        // An inactive category takes no new price; what is left in it is listed on its own.
        ...(type.active ? category : []),
        ...own.map((article): RateSelector => ({
          key: `article-${article.id}`,
          section: 'article',
          label: `${article.displayId} · ${article.name}`,
          description: `Per ${unitText(article.unit)}`,
          unit: `€/${unitText(article.unit)}`,
          kind: 'stock_article',
          materialId: article.id,
          parentKey: type.active ? key : undefined,
          prices: article.prices ?? [],
          cost: purchaseCost([article], article.unit),
        })),
      ];
    });
  return [...machines, ...materials, ...stock];
}

/** The active rule of a group for a selector. */
export const ruleOf = (group: PricingGroup, selector: RateSelector): PricingRule | undefined =>
  group.rules.find(
    (rule) =>
      rule.active &&
      rule.kind === selector.kind &&
      (rule.processId ?? undefined) === selector.processId &&
      (rule.materialTypeId ?? undefined) === selector.materialTypeId &&
      (rule.materialTypeVariantId ?? undefined) === selector.materialTypeVariantId &&
      (rule.materialId ?? undefined) === selector.materialId &&
      (rule.measure ?? undefined) === selector.measure,
  );

/** The name of a row including its type, e.g. "PLA · Silk" for a variant. */
export const selectorName = (selector: RateSelector) =>
  selector.parentLabel ? `${selector.parentLabel} · ${selector.label}` : selector.label;

/** The rate a variant row inherits in a group: the rule of its type, while the variant has none of its own. */
export const inheritedOf = (group: PricingGroup, selector: RateSelector): PricingRule | undefined =>
  selector.materialTypeVariantId ? ruleOf(group, { ...selector, materialTypeVariantId: undefined }) : undefined;

/** The rate of an article's variant, type or category that prices it in a group while it has no price of its own. */
export const fallbackOf = (group: PricingGroup, selector: RateSelector): MaterialPrice | undefined =>
  selector.prices?.find(
    (price) =>
      price.pricingGroupId === group.id &&
      (price.source === 'material_type_variant' || price.source === 'material_type'),
  );

/**
 * Active groups that lack a rate for a selector. Articles are not gaps (without a price they are not sold) and neither
 * are variants (they inherit the rate of their type).
 */
export const pricingGaps = (groups: PricingGroup[], selectors: RateSelector[]) =>
  groups
    .filter((group) => group.active)
    .flatMap((group) =>
      selectors
        .filter(
          (selector) => selector.section !== 'article' && !selector.materialTypeVariantId && !ruleOf(group, selector),
        )
        .map((selector) => ({ group, selector })),
    );
