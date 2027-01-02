import { Fragment, useEffect, useState } from 'react';
import {
  Button,
  IconButton,
  InlineNotification,
  Link as CarbonLink,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
  TextInput,
} from '@carbon/react';
import { Add, ArrowRight, ChevronRight, Renew, TrashCan } from '@carbon/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { removeOrderItem, setOrderItemPriceChange, updateOrderItem } from '../../api/generated/orders/orders';
import type { Order, OrderItem } from '../../api/generated/models';
import { DecimalField } from '../../app/DecimalField';
import { decimalText } from '../../app/decimalInput';
import { RefLink } from '../../app/RefLink';
import { materialQuery } from '../machinelogbook/queries';
import { formatDuration, formatQuantity } from '../machinelogbook/shared/format';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { unitDisplay, unitSymbol } from '../machinelogbook/units';
import { AddOrderItem } from './AddOrderItem';
import { editKeys } from './editKeys';
import { formatMoney } from './formatting';
import { itemKindTag } from './labels';
import { activeItems } from './logic';
import { lineAmountCents, parseDecimalInput, toCents } from './money';
import { financeKeys, useOperationKeys } from './operations';
import {
  changedCents,
  priceChangeText,
  priceDraft,
  priceDraftComplete,
  samePriceDraft,
  typedChange,
} from './priceChange';
import { EditBar, PriceChangeFields, PriceChangeSummary } from './PriceChangeFields';
import { useFinanceMutation } from './queries';
import { TableCard } from './TableCard';

/** Changes that were typed but not applied yet, by the id of the item (or of the order, for its total). */
export type Unapplied = {
  ids: string[];
  /** Someone tried to go on without applying them. */
  asked: boolean;
  mark: (id: string, unapplied: boolean) => void;
};

const quantityOf = (item: OrderItem) =>
  item.kind === 'machine_job' ? '1 job' : `${formatQuantity(item.quantity, 6)} ${unitDisplay(item.unit)}`;

/** The second line of an item: what it was made from and, where the row does not open, a link to it. */
function ItemDetail({ item, links, inventory }: { item: OrderItem; links: boolean; inventory: boolean }) {
  const job = item.snapshot;
  if (job) {
    const usage = job.usages.map(
      (entry) => `${formatQuantity(entry.quantity)} ${unitSymbol(entry.unit)} ${entry.materialName}`,
    );
    const duration = formatDuration(Math.round(Number(job.durationNanoseconds) / 1e9));
    return (
      <>
        {links && item.sourceMachineJobId ? (
          <RefLink reference={job.displayId} id={item.sourceMachineJobId} kind="job" />
        ) : (
          job.displayId
        )}
        {` · ${[...(usage.length ? usage : ['No material']), duration].join(' · ')}`}
      </>
    );
  }
  if (item.kind !== 'inventory_item') return <>{item.kind === 'manual' ? 'Custom line' : 'Job'}</>;
  return links && inventory && item.sourceMaterialId ? (
    <CarbonLink as={Link} to={machineLogbookPaths.material(item.sourceMaterialId)}>
      From inventory
    </CarbonLink>
  ) : (
    <>From inventory</>
  );
}

/**
 * The items of an order: jobs with their frozen charge details, stock and custom lines. On a draft a row opens below
 * itself to change quantity and price or to remove the item, and "Add item" searches everything an order can hold.
 */
export function OrderItems({
  order,
  editable,
  canChangePrices,
  canReadInventory,
  canReadJobs,
  refreshing,
  onRefresh,
  unapplied,
}: {
  order: Order;
  editable: boolean;
  canChangePrices: boolean;
  canReadInventory: boolean;
  canReadJobs: boolean;
  refreshing: boolean;
  onRefresh: (item: OrderItem) => void;
  unapplied: Unapplied;
}) {
  const items = activeItems(order);
  const [adding, setAdding] = useState<'start' | 'asked' | null>(items.length === 0 ? 'start' : null);
  const [open, setOpen] = useState<string | null>(null);
  const columns = editable ? 7 : 6;
  return (
    <div className="list-table order-items">
      <TableCard
        title="Items"
        count={items.length}
        action={
          editable && !adding ? (
            <Button size="lg" renderIcon={Add} onClick={() => setAdding('asked')}>
              Add item
            </Button>
          ) : undefined
        }
      >
        {editable && adding && (
          <AddOrderItem
            order={order}
            canReadInventory={canReadInventory}
            canReadJobs={canReadJobs}
            focus={adding === 'asked'}
            onClose={() => setAdding(null)}
            onAdded={setOpen}
          />
        )}
        <Table aria-label="Order items" size="xl">
          <TableHead>
            <TableRow>
              {editable && (
                <TableHeader className="order-items__toggle">
                  <span className="cds--visually-hidden">Edit</span>
                </TableHeader>
              )}
              <TableHeader>Item</TableHeader>
              <TableHeader className="sales-hide-narrow">Kind</TableHeader>
              <TableHeader className="sales-num sales-hide-narrow">Quantity</TableHeader>
              <TableHeader className="sales-num sales-hide-narrow">Unit price</TableHeader>
              <TableHeader className="sales-hide-narrow">Change</TableHeader>
              <TableHeader className="sales-num">Amount</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns} className="sales-empty-cell">
                  No items yet.
                </TableCell>
              </TableRow>
            )}
            {items.map((item) => {
              // A row with something typed stays open until it is applied or cancelled.
              const isOpen = editable && (open === item.id || unapplied.ids.includes(item.id));
              const toggle = () => setOpen(isOpen ? null : item.id);
              return (
                <Fragment key={item.id}>
                  <TableRow
                    className={`${editable ? 'order-items__row' : ''}${isOpen ? ' order-items__row--open' : ''}`}
                    onClick={editable ? toggle : undefined}
                  >
                    {editable && (
                      <TableCell className="order-items__toggle">
                        <IconButton
                          kind="ghost"
                          size="sm"
                          align="right"
                          label={`Edit ${item.description}`}
                          aria-expanded={isOpen}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggle();
                          }}
                        >
                          <ChevronRight />
                        </IconButton>
                      </TableCell>
                    )}
                    <TableCell className="list-name">
                      <div className="sales-cell">
                        <strong>{item.snapshot?.machineName ?? item.description}</strong>
                        <span className="sales-secondary">
                          <ItemDetail item={item} links={!editable} inventory={canReadInventory} />
                        </span>
                        <span className="sales-secondary sales-show-narrow">
                          {quantityOf(item)}
                          {item.change && ` · ${priceChangeText(item.change)}, ${item.change.reason}`}
                        </span>
                        {(item.sourceChanged || item.snapshot?.overrideReason) && (
                          <span className="sales-inline">
                            {item.sourceChanged && (
                              <Tag type="red" size="sm">
                                Job changed since charged
                              </Tag>
                            )}
                            {item.snapshot?.overrideReason && (
                              <Tag type="outline" size="sm" title={item.snapshot.overrideReason}>
                                Price adjusted
                              </Tag>
                            )}
                            {item.sourceChanged && editable && (
                              <Button
                                kind="ghost"
                                size="sm"
                                renderIcon={Renew}
                                disabled={refreshing}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onRefresh(item);
                                }}
                              >
                                Refresh from job
                              </Button>
                            )}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="sales-hide-narrow">
                      <Tag type={itemKindTag[item.kind].type} size="sm">
                        {itemKindTag[item.kind].label}
                      </Tag>
                    </TableCell>
                    <TableCell className="sales-num sales-hide-narrow">{quantityOf(item)}</TableCell>
                    <TableCell className="sales-num sales-hide-narrow">{formatMoney(item.unitPrice)}</TableCell>
                    <TableCell className="sales-hide-narrow">
                      <PriceChangeSummary change={item.change} />
                    </TableCell>
                    <TableCell className="sales-num">
                      <strong>{formatMoney(item.amount)}</strong>
                    </TableCell>
                  </TableRow>
                  {isOpen && (
                    <TableRow className="order-items__edit">
                      <TableCell colSpan={columns}>
                        <ItemEdit
                          order={order}
                          item={item}
                          canChangePrices={canChangePrices}
                          canReadInventory={canReadInventory}
                          canReadJobs={canReadJobs}
                          asked={unapplied.asked && unapplied.ids.includes(item.id)}
                          mark={unapplied.mark}
                          onClose={() => setOpen(null)}
                        />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </TableCard>
    </div>
  );
}

/** The fields of one item below its row. Nothing is saved before Apply. */
function ItemEdit({
  order,
  item,
  canChangePrices,
  canReadInventory,
  canReadJobs,
  asked,
  mark,
  onClose,
}: {
  order: Order;
  item: OrderItem;
  canChangePrices: boolean;
  canReadInventory: boolean;
  canReadJobs: boolean;
  asked: boolean;
  mark: Unapplied['mark'];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const key = useOperationKeys();
  const job = item.kind === 'machine_job';
  const manual = item.kind === 'manual';
  const [description, setDescription] = useState(item.description);
  const [unit, setUnit] = useState(item.unit);
  const [quantity, setQuantity] = useState(decimalText(item.quantity));
  const [unitPrice, setUnitPrice] = useState(decimalText(item.unitPrice));
  const [price, setPrice] = useState(() => priceDraft(item.change));
  const [checked, setChecked] = useState(false);
  const [removing, setRemoving] = useState(false);
  const parsedQuantity = parseDecimalInput(quantity);
  const parsedPrice = parseDecimalInput(unitPrice);
  const badQuantity = parsedQuantity === null || Number(parsedQuantity) <= 0;
  const badPrice = parsedPrice === null;
  const badText = manual && (!description.trim() || !unit.trim());
  const lineChanged =
    !job &&
    (Number(parsedQuantity) !== Number(item.quantity) ||
      badPrice ||
      Number(parsedPrice) !== Number(item.unitPrice) ||
      (manual && (description.trim() !== item.description || unit.trim() !== item.unit)));
  const priceChanged = !samePriceDraft(price, priceDraft(item.change));
  const dirty = lineChanged || priceChanged;
  useEffect(() => mark(item.id, dirty), [mark, item.id, dirty]);
  useEffect(() => () => mark(item.id, false), [mark, item.id]);

  const article = useQuery({
    ...materialQuery(item.sourceMaterialId ?? ''),
    enabled: canReadInventory && !!item.sourceMaterialId,
  }).data;
  const short = article && !badQuantity && Number(parsedQuantity) > Number(article.unassignedQuantity);

  const close = () => {
    mark(item.id, false);
    onClose();
  };
  const save = useFinanceMutation(async () => {
    let version = order.version;
    if (lineChanged)
      version = (
        await updateOrderItem(order.id, item.id, {
          ...(manual
            ? { kind: 'manual' as const, description: description.trim(), unit: unit.trim() }
            : { kind: 'inventory_item' as const, materialId: item.sourceMaterialId ?? undefined }),
          quantity: parsedQuantity!,
          unitPrice: parsedPrice!,
          expectedVersion: version,
        })
      ).version;
    if (!priceChanged) return;
    try {
      await setOrderItemPriceChange(order.id, item.id, { expectedVersion: version, change: typedChange(price) });
    } catch (error) {
      // The first half is saved: load the new version, so that applying again sends only the rest.
      if (lineChanged) await client.invalidateQueries({ queryKey: financeKeys });
      throw error;
    }
  }, close);
  const remove = useFinanceMutation(() => {
    const input = { expectedVersion: order.version };
    return removeOrderItem(order.id, item.id, { ...input, operationKey: key(`remove-${item.id}`, input) });
  }, close);
  const busy = save.isPending || remove.isPending;
  const apply = () => {
    if (busy) return;
    setChecked(true);
    if (!dirty) close();
    else if (priceDraftComplete(price) && (job || !(badQuantity || badPrice || badText))) save.mutate(undefined);
  };
  const base = job || badQuantity || badPrice ? toCents(item.baseAmount) : lineAmountCents(parsedQuantity, parsedPrice);

  const source =
    job && canReadJobs && item.sourceMachineJobId
      ? { label: 'Open job', to: machineLogbookPaths.job(item.sourceMachineJobId) }
      : item.sourceMaterialId && canReadInventory
        ? { label: 'Open article', to: machineLogbookPaths.material(item.sourceMaterialId) }
        : null;
  const actions = (
    <span className="order-edit__side">
      {source && (
        <Button as={Link} to={source.to} size="sm" kind="ghost" renderIcon={ArrowRight}>
          {source.label}
        </Button>
      )}
      {removing ? (
        <>
          <Button size="sm" kind="danger" onClick={() => !busy && remove.mutate(undefined)}>
            {remove.isPending ? 'Removing…' : 'Remove item'}
          </Button>
          <Button size="sm" kind="ghost" onClick={() => setRemoving(false)}>
            Keep
          </Button>
        </>
      ) : (
        <Button size="sm" kind="danger--ghost" renderIcon={TrashCan} onClick={() => setRemoving(true)}>
          Remove
        </Button>
      )}
    </span>
  );
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- one listener for the fields inside, the group itself is never focused
    <div
      className="order-edit"
      role="group"
      aria-label={`Change ${item.description}`}
      onKeyDown={editKeys(apply, close)}
    >
      {manual && (
        <div className="order-edit__text">
          <TextInput
            size="sm"
            id={`${item.id}-description`}
            labelText="Description"
            maxLength={500}
            value={description}
            invalid={!description.trim()}
            invalidText="Enter a description"
            onChange={(event) => setDescription(event.target.value)}
          />
          <TextInput
            size="sm"
            id={`${item.id}-unit`}
            labelText="Unit"
            maxLength={40}
            value={unit}
            invalid={!unit.trim()}
            invalidText="Enter a unit"
            onChange={(event) => setUnit(event.target.value)}
          />
        </div>
      )}
      <div className="order-edit__fields">
        {!job && (
          <div className="order-edit__line">
            <DecimalField
              size="sm"
              id={`${item.id}-quantity`}
              labelText={`Quantity (${unitDisplay(item.unit)})`}
              value={quantity}
              invalid={badQuantity}
              invalidText="Enter a number above 0"
              onChange={setQuantity}
            />
            <DecimalField
              size="sm"
              id={`${item.id}-unit-price`}
              labelText="Unit price (€)"
              value={unitPrice}
              invalid={badPrice}
              invalidText="Enter a price"
              onChange={setUnitPrice}
            />
          </div>
        )}
        {canChangePrices && (
          <PriceChangeFields
            id={item.id}
            label="Discount or extra"
            draft={price}
            checked={checked || asked}
            onChange={setPrice}
          />
        )}
      </div>
      {short && (
        <InlineNotification
          kind="warning"
          lowContrast
          hideCloseButton
          title="Low stock"
          subtitle={`Only ${formatQuantity(article.unassignedQuantity, 6)} ${unitDisplay(item.unit)} in loose stock. The order cannot be finalized until stock is received.`}
        />
      )}
      {!job || canChangePrices ? (
        <EditBar
          order={order}
          before={toCents(item.amount)}
          after={changedCents(base, typedChange(price))}
          asked={asked}
          pending={save.isPending}
          error={save.error ?? remove.error}
          onApply={apply}
          onCancel={close}
        >
          {actions}
        </EditBar>
      ) : (
        <div className="order-edit__bar">{actions}</div>
      )}
    </div>
  );
}
