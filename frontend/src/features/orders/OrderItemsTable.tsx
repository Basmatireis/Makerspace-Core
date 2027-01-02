import type { ReactNode } from 'react';
import {
  Button,
  IconButton,
  Link as CarbonLink,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@carbon/react';
import { Edit, Renew, TrashCan } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import type { Order, OrderItem, OrderPriceChange } from '../../api/generated/models';
import { AttentionFlag, attentionColumnClassName } from '../../app/components/AttentionFlag';
import { formatDateTimeRange } from '../../app/dateTime';
import { RefLink } from '../../app/RefLink';
import { formatDuration, formatQuantity } from '../machinelogbook/shared/format';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { formatMoney } from './formatting';
import { activeItems } from './logic';
import { PriceChangeFields, PriceChangeSummary } from './PriceChangeFields';
import { TableCard } from './TableCard';
import { unitDisplay, unitSymbol } from '../machinelogbook/units';

type Props = {
  order: Order;
  editable: boolean;
  busy: boolean;
  canReadInventory?: boolean;
  /** The "Add" button of a draft. */
  action?: ReactNode;
  /** Set for people who may change prices while the order is a draft. */
  onChangePrice?: (item: OrderItem, change: OrderPriceChange | null) => Promise<unknown>;
  onUnsavedChange: (id: string, unsaved: boolean) => void;
  onRefresh: (item: OrderItem) => void;
  onRemove: (item: OrderItem) => void;
  onEdit: (item: OrderItem) => void;
};

const kindTag: Record<OrderItem['kind'], { label: string; type: 'teal' | 'gray' | 'outline' }> = {
  machine_job: { label: 'Job', type: 'teal' },
  inventory_item: { label: 'Stock', type: 'gray' },
  manual: { label: 'Custom', type: 'outline' },
};

function ItemName({ item, canReadInventory }: { item: OrderItem; canReadInventory: boolean }) {
  if (item.sourceMachineJobId && item.snapshot)
    return (
      <RefLink reference={item.snapshot.displayId} id={item.sourceMachineJobId} kind="job">
        {item.description}
      </RefLink>
    );
  if (item.kind === 'inventory_item' && item.sourceMaterialId && canReadInventory)
    return (
      <CarbonLink as={Link} to={machineLogbookPaths.material(item.sourceMaterialId)}>
        {item.description}
      </CarbonLink>
    );
  return <span>{item.description}</span>;
}

function ItemDetail({ item }: { item: OrderItem }) {
  const snapshot = item.snapshot;
  if (!snapshot)
    return (
      <>{item.kind === 'inventory_item' ? 'From inventory' : item.kind === 'machine_job' ? 'Job' : 'Custom line'}</>
    );
  const usage =
    snapshot.usages
      .map((entry) => `${formatQuantity(entry.quantity)} ${unitSymbol(entry.unit)} ${entry.materialName}`)
      .join(', ') || 'No material';
  return (
    <>
      {snapshot.displayId} · {snapshot.machineName} · {formatDateTimeRange(snapshot.startsAt, snapshot.endsAt)} (
      {formatDuration(Math.round(Number(snapshot.durationNanoseconds) / 1e9))}) · {usage}
      {snapshot.pricing ? ` · ${snapshot.pricing.pricingGroupName} prices` : ''}
    </>
  );
}

/** The items of an order: jobs with their frozen charge details, stock and custom lines. */
export function OrderItemsTable({
  order,
  editable,
  busy,
  canReadInventory = false,
  action,
  onChangePrice,
  onUnsavedChange,
  onRefresh,
  onRemove,
  onEdit,
}: Props) {
  const items = activeItems(order);
  const draft = order.status === 'draft';
  const showChanges = !!onChangePrice || items.some((item) => item.change);
  return (
    <TableCard title="Items" count={items.length} action={action}>
      <Table aria-label="Order items" size="lg" className="sales-items">
        <TableHead>
          <TableRow>
            <TableHeader>Item</TableHeader>
            <TableHeader className="sales-hide-narrow sales-items__kind">Kind</TableHeader>
            <TableHeader className="sales-num sales-hide-narrow">Quantity</TableHeader>
            {showChanges ? (
              <>
                <TableHeader className="sales-num">Price</TableHeader>
                <TableHeader>Change</TableHeader>
              </>
            ) : (
              <TableHeader className="sales-num sales-hide-narrow">Unit price</TableHeader>
            )}
            <TableHeader className="sales-num">Amount</TableHeader>
            {editable ? (
              <TableHeader className="sales-row-actions">
                <span className="cds--visually-hidden">Actions</span>
              </TableHeader>
            ) : (
              <TableHeader className={attentionColumnClassName}>
                <span className="cds--visually-hidden">Needs attention</span>
              </TableHeader>
            )}
          </TableRow>
        </TableHead>
        <TableBody>
          {items.length === 0 && (
            <TableRow>
              <TableCell colSpan={showChanges ? 7 : 6} className="sales-empty-cell">
                No items yet.{draft ? ' Add a job, something from inventory or a custom line.' : ''}
              </TableCell>
            </TableRow>
          )}
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <div className="sales-cell">
                  <ItemName item={item} canReadInventory={canReadInventory} />
                  <span className="sales-secondary">
                    <ItemDetail item={item} />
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
                          disabled={busy}
                          onClick={() => onRefresh(item)}
                        >
                          Refresh from job
                        </Button>
                      )}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell className="sales-hide-narrow sales-items__kind">
                <Tag type={kindTag[item.kind].type} size="sm">
                  {kindTag[item.kind].label}
                </Tag>
              </TableCell>
              <TableCell className="sales-num sales-hide-narrow">
                {item.kind === 'machine_job'
                  ? '1 job'
                  : `${formatQuantity(item.quantity, 6)} ${unitDisplay(item.unit)}`}
                {showChanges && item.kind !== 'machine_job' && Number(item.quantity) !== 1 && (
                  <span className="sales-secondary sales-block">{formatMoney(item.unitPrice)} each</span>
                )}
              </TableCell>
              {showChanges ? (
                <>
                  <TableCell className="sales-num sales-items__base">{formatMoney(item.baseAmount)}</TableCell>
                  <TableCell className="sales-items__change">
                    {onChangePrice ? (
                      <PriceChangeFields
                        id={item.id}
                        name={item.description}
                        change={item.change}
                        onSave={(change) => onChangePrice(item, change)}
                        onUnsavedChange={onUnsavedChange}
                      />
                    ) : (
                      <PriceChangeSummary change={item.change} />
                    )}
                  </TableCell>
                </>
              ) : (
                <TableCell className="sales-num sales-hide-narrow">{formatMoney(item.unitPrice)}</TableCell>
              )}
              <TableCell className="sales-num sales-items__amount">
                <strong>{formatMoney(item.amount)}</strong>
              </TableCell>
              {editable ? (
                <TableCell className="sales-row-actions">
                  {(item.kind === 'manual' || item.kind === 'inventory_item') && (
                    <IconButton label={`Edit ${item.description}`} kind="ghost" size="sm" onClick={() => onEdit(item)}>
                      <Edit />
                    </IconButton>
                  )}
                  <IconButton
                    label={`Remove ${item.description}`}
                    kind="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => onRemove(item)}
                  >
                    <TrashCan />
                  </IconButton>
                </TableCell>
              ) : (
                <TableCell className={attentionColumnClassName}>
                  <AttentionFlag
                    attention={
                      item.sourceChanged
                        ? [
                            {
                              code: 'source_changed',
                              message: 'The job changed after it was charged; the charge keeps the original price.',
                            },
                          ]
                        : []
                    }
                  />
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableCard>
  );
}
