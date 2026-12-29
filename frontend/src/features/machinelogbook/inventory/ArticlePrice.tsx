import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deletePricingRule } from '../../../api/generated/pricing/pricing';
import type { Material } from '../../../api/generated/models';
import { unitLabel } from '../components/inventoryShared';
import { machineLogbookKeys } from '../queries';
import { articleUnitLabel } from '../units';
import { PriceLines, PurchaseCostLines, rateNumber } from './PriceLines';
import { purchaseCostOf, rateFor, ruleAt } from './prices';
import { sameLevel, type ArticlePrices } from './stock';

/** The prices that count for an article: the ones it shares with others, or its own. */
export function ArticlePrice({
  article,
  articles,
  prices,
}: {
  article: Material;
  articles: readonly Material[];
  prices: ArticlePrices;
}) {
  const client = useQueryClient();
  const [startOwn, setStartOwn] = useState(false);
  const { book, canManage, typeOf, levelsOf, levelOf, sharing } = prices;
  const levels = levelsOf(article);
  const share = useMutation({
    // Without prices of its own the article takes those of its variant or type again.
    mutationFn: async () => {
      for (const group of book?.groups ?? []) {
        const rule = ruleAt(group, levels[0].target);
        if (rule) await deletePricingRule(rule.id, { expectedVersion: rule.version });
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: machineLogbookKeys.all }),
  });
  const unit = articleUnitLabel(article.unit, article.countLabel);
  const cost = <PurchaseCostLines price={prices.priceOf(article)} costs={[purchaseCostOf(article)]} unit={unit} />;

  if (!book)
    return (
      <>
        {prices.pricesFailed && <p className="inv-quiet">The prices could not be loaded.</p>}
        <div className="inv-lines">
          {article.prices.map((price) => (
            <div key={price.pricingGroupId} className="inv-line inv-line--fixed">
              <span>{price.pricingGroupName}</span>
              <b>
                {rateNumber(Number(price.rate))} / {unit}
              </b>
            </div>
          ))}
        </div>
        {article.prices.length === 0 && !prices.pricesFailed && <p className="inv-quiet">No price yet.</p>}
        {cost}
      </>
    );

  const inUse = levelOf(article);
  // Where the price in use stands: 0 is the article itself.
  const position = startOwn
    ? 0
    : Math.max(
        0,
        levels.findIndex((level) => sameLevel(level, inUse)),
      );
  const own = position === 0;
  const type = typeOf(article);
  const name = [
    article.materialTypeName,
    levels[position].target.kind === 'material' && levels[position].target.materialTypeVariantId && article.variant,
  ]
    .filter(Boolean)
    .join(' ');
  const others = own ? 1 : sharing(articles, levels[position]).length;
  const wider = levels.length > 1 && rateFor(book, levels.slice(1)) !== null;
  return (
    <>
      <PriceLines
        key={position}
        id={`price-${article.id}`}
        book={book}
        levels={levels.slice(position)}
        unit={own ? unit : unitLabel(type?.unit ?? article.unit)}
        canManage={canManage}
        startOpen={startOwn}
      />
      <div className="inv-shared">
        {own ? (
          <span>{inUse || startOwn ? 'Only for this article' : 'Without a price it cannot be charged'}</span>
        ) : (
          <span>{others > 1 ? `Shared by ${others} ${name} articles` : `The price of all ${name}`}</span>
        )}
        {canManage && !own && (
          <button type="button" className="cds--link" onClick={() => setStartOwn(true)}>
            Own price for this one
          </button>
        )}
        {canManage && own && wider && (
          <button
            type="button"
            className="cds--link"
            disabled={share.isPending}
            onClick={() => {
              setStartOwn(false);
              share.mutate();
            }}
          >
            Share the {article.materialTypeName} price
          </button>
        )}
      </div>
      {share.isError && <p className="inv-problem">The price was not changed. Try again.</p>}
      {cost}
    </>
  );
}
