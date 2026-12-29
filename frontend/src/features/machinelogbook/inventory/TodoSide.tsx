import type { Material } from '../../../api/generated/models';
import { DetailPanel } from '../../../app/components/DetailPanel';
import { formatQuantity } from '../components/inventoryShared';
import { articleUnitLabel } from '../units';
import { colorsOf, Swatch } from './colour';
import { drawingOf, MaterialArt } from './MaterialArt';
import { rateNumber } from './PriceLines';
import { BELOW_COST, isLow, type ArticlePrices } from './stock';

const FIRST = 4;
export type TodoFilter = 'low' | 'none' | 'loss';

/** What the panel shows while nothing is chosen: the articles that need someone. */
export function TodoSide({
  articles,
  prices,
  waiting,
  onPick,
  onAll,
  onWaiting,
}: {
  /** Active articles. */
  articles: readonly Material[];
  prices: ArticlePrices;
  /** Spools that printers read and nobody registered. */
  waiting: number;
  onPick: (id: string) => void;
  onAll: (filter: TodoFilter) => void;
  onWaiting: () => void;
}) {
  const share = (article: Material) => Number(article.quantity) / (Number(article.lowStockThreshold) || 1);
  const lists: { id: TodoFilter; title: string; articles: Material[]; value: (article: Material) => string }[] = [
    {
      id: 'low' as const,
      title: 'Running low',
      articles: articles.filter(isLow).sort((a, b) => share(a) - share(b)),
      value: (article: Material) => formatQuantity(article.quantity, article.unit, article.countLabel),
    },
    {
      id: 'none' as const,
      title: 'Without a price',
      articles: articles.filter((article) => prices.priceOf(article) === null),
      value: () => '',
    },
    {
      id: 'loss' as const,
      title: BELOW_COST,
      articles: articles.filter(prices.isLoss),
      value: (article: Material) =>
        `${rateNumber(prices.priceOf(article) ?? 0)} / ${articleUnitLabel(article.unit, article.countLabel)}`,
    },
  ].filter((list) => list.articles.length > 0);
  return (
    <DetailPanel className="inv-side inv-todo">
      <h2>{lists.length > 0 || waiting > 0 ? 'Needs a look' : 'Everything is fine'}</h2>
      {waiting > 0 && (
        <section>
          <h3>
            Spools nobody registered<span>{waiting}</span>
          </h3>
          <button type="button" className="cds--link" onClick={onWaiting}>
            Show {waiting === 1 ? 'it' : 'them'}
          </button>
        </section>
      )}
      {lists.map((list) => (
        <section key={list.id}>
          <h3>
            {list.title}
            <span>{list.articles.length}</span>
          </h3>
          <ul>
            {list.articles.slice(0, FIRST).map((article) => (
              <li key={article.id}>
                <button type="button" onClick={() => onPick(article.id)}>
                  <span className="inv-dot">
                    {drawingOf(article.kind, article.materialTypeName) ? (
                      <MaterialArt
                        kind={article.kind}
                        name={article.materialTypeName}
                        colors={colorsOf([article])}
                        size={32}
                      />
                    ) : (
                      <Swatch colors={colorsOf([article])} label={article.colorName} />
                    )}
                  </span>
                  <span>{article.name}</span>
                  <span>{list.value(article)}</span>
                </button>
              </li>
            ))}
          </ul>
          {list.articles.length > FIRST && (
            <button type="button" className="cds--link" onClick={() => onAll(list.id)}>
              Show all {list.articles.length}
            </button>
          )}
        </section>
      ))}
    </DetailPanel>
  );
}
