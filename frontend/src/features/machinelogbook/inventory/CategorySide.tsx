import { useState } from 'react';
import { OverflowMenuItem } from '@carbon/react';
import type { Material, MaterialType } from '../../../api/generated/models';
import { DetailPanel } from '../../../app/components/DetailPanel';
import { unitLabel } from '../components/inventoryShared';
import { colorsOf } from './colour';
import { MaterialArt, drawingOf } from './MaterialArt';
import { PanelHero } from './PanelHero';
import { PriceFigure, PriceLines, PurchaseCostLines, rateNumber } from './PriceLines';
import { hasOwnPrice, purchaseCostOf, rateFor, typeLevel, variantLevel } from './prices';
import { articleCount, stockSum, type ArticlePrices } from './stock';

/** A material type or part category: the price its articles share, for all of them or for one variant. */
export function CategorySide({
  type,
  articles,
  prices,
  onEdit,
  onDelete,
  onClose,
}: {
  type: MaterialType;
  /** The active articles of the type. */
  articles: readonly Material[];
  prices: ArticlePrices;
  /** Both only for people who may manage articles. */
  onEdit?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const { book, canManage, sharing } = prices;
  // Null is the type itself.
  const [variantId, setVariantId] = useState<string | null>(null);
  const variant = type.variants.find((item) => item.id === variantId);
  const levelsOf = (id: string | null) => (id ? [variantLevel(type, id), typeLevel(type)] : [typeLevel(type)]);
  const levels = levelsOf(variant?.id ?? null);
  const all = `All ${type.name}`;
  const paying = sharing(articles, levels[0]);
  const costs = (
    paying.length > 0 ? paying : articles.filter((item) => !variant || item.variantId === variant.id)
  ).filter((item) => item.unit === type.unit);
  const sum = stockSum(articles);

  return (
    <DetailPanel className="inv-side">
      <PanelHero
        color={colorsOf(articles).length === 1 ? colorsOf(articles)[0] : null}
        art={
          drawingOf(type.kind, type.name) && (
            <MaterialArt kind={type.kind} name={type.name} colors={colorsOf(articles)} size={104} />
          )
        }
        title={type.name}
        subtitle={[articleCount(articles.length), sum, !type.active && 'inactive'].filter(Boolean).join(' · ')}
        onClose={onClose}
        menu={[
          onEdit && <OverflowMenuItem key="edit" itemText="Edit" onClick={onEdit} />,
          onDelete && <OverflowMenuItem key="delete" itemText="Delete" isDelete hasDivider onClick={onDelete} />,
        ]}
      />
      <section>
        <h3>{type.variants.length === 0 ? 'Price' : variant ? `${type.name} ${variant.name}` : all}</h3>
        {book ? (
          <PriceLines
            key={variant?.id ?? type.id}
            id={`price-${variant?.id ?? type.id}`}
            book={book}
            levels={levels}
            unit={unitLabel(type.unit)}
            canManage={canManage}
          />
        ) : (
          <p className="inv-quiet">
            {prices.pricesFailed ? 'The prices could not be loaded.' : 'You need permission to see price groups.'}
          </p>
        )}
        <PurchaseCostLines
          price={book ? rateFor(book, levels) : null}
          costs={costs.map(purchaseCostOf)}
          unit={unitLabel(type.unit)}
        />
      </section>
      {book && type.variants.length > 0 && (
        <ul className="inv-kinds" aria-label="Variants">
          {[null, ...type.variants].map((item) => {
            const [own] = levelsOf(item?.id ?? null);
            const price = rateFor(book, levelsOf(item?.id ?? null));
            return (
              <li key={item?.id ?? 'all'}>
                <button
                  type="button"
                  aria-pressed={item?.id === variant?.id}
                  onClick={() => setVariantId(item?.id ?? null)}
                >
                  <span>{item?.name ?? all}</span>
                  {hasOwnPrice(book, own) && price !== null ? (
                    <span>
                      {rateNumber(price)} <em>/ {unitLabel(type.unit)}</em>
                    </span>
                  ) : item && price !== null ? (
                    <em>same price</em>
                  ) : item ? (
                    <PriceFigure price={null} unit="" />
                  ) : (
                    <em>no shared price</em>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </DetailPanel>
  );
}
