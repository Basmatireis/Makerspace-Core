import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createPricingRule, deletePricingRule, updatePricingRule } from '../../../api/generated/pricing/pricing';
import type {
  CreatePricingRuleRequest,
  Material,
  MaterialType,
  MaterialUnit,
  PricingGroup,
  PricingRule,
} from '../../../api/generated/models';
import { machineLogbookKeys, pricingQuery } from '../queries';
import { useCan } from '../shared/useCan';
import { convertQuantity } from '../units';

/** What a price can stand at, without the rate. */
export type PriceTarget = Omit<CreatePricingRuleRequest, 'rate'>;
/** Where a price is looked for: the targets from the most specific to the widest, each with the unit its rate is per. */
export type PriceLevel = { target: PriceTarget; unit?: MaterialUnit };

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? null) === (b ?? null);

export const ruleAt = (group: PricingGroup | undefined, target: PriceTarget): PricingRule | undefined =>
  group?.rules.find(
    (rule) =>
      rule.active &&
      rule.kind === target.kind &&
      same(rule.processId, target.processId) &&
      same(rule.measure, target.measure) &&
      same(rule.materialTypeId, target.materialTypeId) &&
      same(rule.materialTypeVariantId, target.materialTypeVariantId) &&
      same(rule.materialId, target.materialId),
  );

export const typeLevel = (type: Pick<MaterialType, 'id' | 'unit'>): PriceLevel => ({
  target: { kind: 'material', materialTypeId: type.id },
  unit: type.unit,
});
export const variantLevel = (type: Pick<MaterialType, 'id' | 'unit'>, variantId: string): PriceLevel => ({
  target: { kind: 'material', materialTypeId: type.id, materialTypeVariantId: variantId },
  unit: type.unit,
});
export const articleLevel = (material: Pick<Material, 'id' | 'unit'>): PriceLevel => ({
  target: { kind: 'stock_article', materialId: material.id },
  unit: material.unit,
});
/** Machine time of a process, per hour. */
export const runtimeLevel = (processId: string): PriceLevel => ({ target: { kind: 'machine_runtime', processId } });
/** A counted measure of a process, per block. */
export const measureLevel = (processId: string, measure: string): PriceLevel => ({
  target: { kind: 'machine_measure', processId, measure },
});
/** An article takes its own price, else that of its variant, else that of its type. */
export const levelsOfArticle = (material: Material, type: Pick<MaterialType, 'id' | 'unit'>): PriceLevel[] => [
  articleLevel(material),
  ...(material.variantId ? [variantLevel(type, material.variantId)] : []),
  typeLevel(type),
];

export type PriceBook = {
  /** The active groups in the order they count, the normal prices last. */
  groups: PricingGroup[];
  normal: PricingGroup | undefined;
};

export const priceBook = (all: readonly PricingGroup[]): PriceBook => {
  const groups = all.filter((group) => group.active);
  return { groups, normal: groups.find((group) => group.isDefault) };
};

/** Whether anything has a price of its own at a level, in any group. */
export const hasOwnPrice = ({ groups }: PriceBook, { target }: PriceLevel) =>
  groups.some((group) => ruleAt(group, target));

/**
 * The rate a group pays, per the unit of the first level: at each level its own rate, else the normal one, and the most
 * specific level that has either wins. This is how the server prices, see "Material rate resolution" in the docs.
 */
export function rateFor(book: PriceBook, levels: readonly PriceLevel[], group = book.normal): number | null {
  for (const { target, unit } of levels) {
    const rule = ruleAt(group, target) ?? ruleAt(book.normal, target);
    if (!rule) continue;
    const from = rule.materialUnit ?? unit;
    const to = levels[0].unit;
    return from && to && from !== to ? Number(rule.rate) * convertQuantity(1, to, from) : Number(rule.rate);
  }
  return null;
}

/** The first level that has a price of its own, the one an article shares with others. */
export const levelInUse = (book: PriceBook, levels: readonly PriceLevel[]) =>
  levels.find((level) => hasOwnPrice(book, level));

export function usePriceBook() {
  const can = useCan();
  const query = useQuery({ ...pricingQuery(), enabled: can('pricing.read') });
  return { book: query.data ? priceBook(query.data.items) : undefined, canManage: can('pricing.manage'), query };
}

/** Sets the price of a group at a target; null takes it away, so the next wider price counts again. */
export function useSavePrice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      group,
      target,
      rate,
    }: {
      group: PricingGroup;
      target: PriceTarget;
      rate: string | null;
    }): Promise<unknown> => {
      const rule = ruleAt(group, target);
      if (rate === null)
        return rule ? deletePricingRule(rule.id, { expectedVersion: rule.version }) : Promise.resolve();
      return rule
        ? updatePricingRule(rule.id, { ...target, rate, active: true, expectedVersion: rule.version })
        : createPricingRule(group.id, { ...target, rate });
    },
    onSettled: () => client.invalidateQueries({ queryKey: machineLogbookKeys.all }),
  });
}

/** What the stock of an article cost: on average, and at the last purchase. Null while it has never been bought. */
export type PurchaseCost = { average: number | null; last: { cost: number; occurredAt: string } | null };

export const purchaseCostOf = (material: Material): PurchaseCost => ({
  average: Number(material.averageUnitCost) > 0 ? Number(material.averageUnitCost) : null,
  last: material.lastPurchase
    ? { cost: Number(material.lastPurchase.unitCost), occurredAt: material.lastPurchase.occurredAt }
    : null,
});

/** Below what the stock cost on average, or below what it cost last time. A price of zero is meant to be free. */
export const isBelowCost = (price: number | null, { average, last }: PurchaseCost) =>
  price !== null && price > 0 && price < Math.max(average ?? 0, last?.cost ?? 0);

/** The normal price of an article; people who may not read the price groups get the one the server resolved. */
export function normalPriceOf(
  material: Material,
  type: Pick<MaterialType, 'id' | 'unit'> | undefined,
  book?: PriceBook,
): number | null {
  if (book && type) return rateFor(book, levelsOfArticle(material, type));
  return material.prices[0] ? Number(material.prices[0].rate) : null;
}
