import { useState } from 'react';
import {
  Button,
  Checkbox,
  InlineNotification,
  Link,
  Pagination,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
  TextInput,
} from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import type {
  WorkingGroupBudgetPeriod,
  WorkingGroupPurchase,
  WorkingGroupPurchaseOrder,
} from '../../api/generated/models';
import {
  arrivedWorkingGroupPurchaseOrder,
  createWorkingGroupPurchaseOrder,
  getDownloadWorkingGroupPurchaseOrderInvoiceUrl,
} from '../../api/generated/working-groups/working-groups';
import { formatDate } from '../../app/dateTime';
import { useNotify } from '../../app/toasts';
import { formatCents, toCents } from '../orders/money';
import { amountCents } from './financeModel';
import { financeRulesOptions, purchaseOrdersOptions } from './financeQueries';
import { HTU_ADDRESS, formActionLabel, nextForm } from './formModel';
import { projectsOptions } from './projectQueries';
import { plural } from './taskModel';
import type { PurchaseActions } from './usePurchaseActions';
import { taskErrorText, useWgMutation } from './useWgMutation';

/** Finance managers: pick approved central purchases of the period, mark them as ordered, follow the orders placed. */
export function CollectiveOrder({
  purchases,
  period,
  first,
  actions,
}: {
  purchases: readonly WorkingGroupPurchase[];
  period: WorkingGroupBudgetPeriod | undefined;
  /** The purchase the order starts with; anything else starts with none. */
  first: string;
  actions: PurchaseActions;
}) {
  const notify = useNotify();
  const orders = useQuery(purchaseOrdersOptions);
  const rules = useQuery(financeRulesOptions);
  const running = useQuery(projectsOptions({ status: 'running' }));
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set([first]));
  const [shop, setShop] = useState('');
  const [projectId, setProjectId] = useState('');
  const [touched, setTouched] = useState(false);

  const waiting = purchases.filter(
    (purchase) =>
      purchase.how === 'central' &&
      purchase.status === 'approved' &&
      !purchase.orderId &&
      purchase.periodId === period?.id,
  );
  const chosen = waiting.filter((purchase) => picked.has(purchase.id));
  const allChecked = waiting.length > 0 && chosen.length === waiting.length;
  const total = chosen.reduce((sum, purchase) => sum + amountCents(purchase), 0);
  const threshold = rules.data ? toCents(rules.data.projectThreshold) : null;
  // Purchases of one project bring their project number along.
  const sameProject = chosen.length > 0 && chosen.every((p) => p.projectId && p.projectId === chosen[0].projectId);
  const needsProject = threshold !== null && threshold > 0 && total >= threshold && !sameProject;
  const requests = rules.data?.projectRequests ?? [];
  const toggle = (id: string, on: boolean) =>
    setPicked((previous) => {
      const next = new Set(previous);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const place = useWgMutation(() =>
    createWorkingGroupPurchaseOrder({
      shop: shop.trim(),
      purchaseIds: chosen.map((purchase) => purchase.id),
      ...(!needsProject
        ? {}
        : requests.some((request) => request.id === projectId)
          ? { projectRequestId: projectId }
          : { projectId }),
    }),
  );
  const shopError = touched && shop.trim() === '' ? 'Enter the shop.' : undefined;
  const projectError = touched && needsProject && projectId === '' ? 'Choose the project.' : undefined;
  const submit = () => {
    setTouched(true);
    if (chosen.length === 0 || shop.trim() === '' || (needsProject && projectId === '')) return;
    place.mutate(undefined, {
      onSuccess: () => {
        notify({ kind: 'success', title: 'Marked as ordered' });
        setPicked(new Set());
        setShop('');
        setProjectId('');
        setTouched(false);
      },
    });
  };

  const [orderPage, setOrderPage] = useState({ page: 1, pageSize: 10 });
  const arrived = useWgMutation((order: { id: string; version: number }) =>
    arrivedWorkingGroupPurchaseOrder(order.id, { expectedVersion: order.version }),
  );
  return (
    <div className="wg-collective">
      <div className="wg-collective__top">
        <section className="wg-card-list" aria-label="Approved purchases to order">
          <Table size="md" aria-label="Approved purchases to order">
            <TableHead>
              <TableRow>
                <TableHeader>
                  <Checkbox
                    id="wg-pick-all"
                    labelText="Select all"
                    hideLabel
                    checked={allChecked}
                    indeterminate={chosen.length > 0 && !allChecked}
                    disabled={waiting.length === 0}
                    onChange={(_, { checked }) => setPicked(checked ? new Set(waiting.map((p) => p.id)) : new Set())}
                  />
                </TableHeader>
                <TableHeader>Item</TableHeader>
                <TableHeader>Group</TableHeader>
                <TableHeader>Amount</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {waiting.map((purchase) => (
                <TableRow key={purchase.id}>
                  <TableCell>
                    <Checkbox
                      id={`wg-pick-${purchase.id}`}
                      labelText={`Select ${purchase.item}`}
                      hideLabel
                      checked={picked.has(purchase.id)}
                      onChange={(_, { checked }) => toggle(purchase.id, checked)}
                    />
                  </TableCell>
                  <TableCell>
                    {purchase.quantity} × {purchase.item}
                  </TableCell>
                  <TableCell>{purchase.groupName}</TableCell>
                  <TableCell>{formatCents(amountCents(purchase))}</TableCell>
                </TableRow>
              ))}
              {waiting.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4}>Nothing to order.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </section>

        <section className="wg-sbar wg-order-card" aria-label="This order">
          <h3 className="wg-subhead">This order</h3>
          <div className="wg-minetile__row">
            <span>Items</span>
            <span>{chosen.length}</span>
          </div>
          <div className="wg-minetile__row">
            <span>Invoice total</span>
            <span>{formatCents(total)}</span>
          </div>
          <TextInput
            id="wg-order-shop"
            labelText="Shop"
            value={shop}
            invalid={Boolean(shopError)}
            invalidText={shopError}
            onChange={(event) => setShop(event.target.value)}
          />
          {needsProject && (
            <Select
              id="wg-order-project"
              labelText="Project it belongs to"
              helperText="From this amount on HTU wants a project number."
              value={projectId}
              invalid={Boolean(projectError)}
              invalidText={projectError}
              onChange={(event) => setProjectId(event.target.value)}
            >
              <SelectItem value="" text="Choose one" />
              {(running.data?.items ?? []).map((project) => (
                <SelectItem
                  key={project.id}
                  value={project.id}
                  text={[project.wirefNumber, project.title].filter(Boolean).join(' · ')}
                />
              ))}
              {requests.map((request) => (
                <SelectItem key={request.id} value={request.id} text={`${request.number} ${request.label}`} />
              ))}
            </Select>
          )}
          {place.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Not ordered"
              subtitle={taskErrorText(place.error, 'Reload and check the items.')}
            />
          )}
          <p className="wg-helper">Have it invoiced to {HTU_ADDRESS}.</p>
          {touched && chosen.length === 0 && <p className="wg-buyrow__error">Tick what you ordered.</p>}
          <Button kind="primary" size="md" disabled={place.isPending} onClick={submit}>
            Mark as ordered
          </Button>
        </section>
      </div>

      <section className="wg-card-list" aria-labelledby="wg-orders-h">
        <h3 id="wg-orders-h" className="wg-subhead wg-subhead--pad">
          Orders placed
        </h3>
        {orders.data?.truncated && (
          <InlineNotification kind="warning" lowContrast hideCloseButton title="Not all orders are shown." />
        )}
        {arrived.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not saved"
            subtitle={taskErrorText(arrived.error, 'Try again.')}
          />
        )}
        <Table size="md" aria-label="Orders placed">
          <TableHead>
            <TableRow>
              <TableHeader>Date</TableHeader>
              <TableHeader>Shop</TableHeader>
              <TableHeader>Items</TableHeader>
              <TableHeader>Groups</TableHeader>
              <TableHeader>Project</TableHeader>
              <TableHeader>Invoice total</TableHeader>
              <TableHeader>Status</TableHeader>
              <TableHeader>
                <span className="wg-visually-hidden">Actions</span>
              </TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {(orders.data?.items ?? [])
              .slice((orderPage.page - 1) * orderPage.pageSize, orderPage.page * orderPage.pageSize)
              .map((order) => {
                const members = purchases.filter((purchase) => purchase.orderId === order.id);
                const groups = [...new Set(members.map((purchase) => purchase.groupName))].join(', ');
                return (
                  <TableRow key={order.id}>
                    <TableCell>{formatDate(order.createdAt)}</TableCell>
                    <TableCell>{order.shop}</TableCell>
                    <TableCell>{plural(order.purchaseIds.length, 'item')}</TableCell>
                    <TableCell>{groups || '–'}</TableCell>
                    <TableCell>{order.projectNumber ?? '–'}</TableCell>
                    <TableCell>{formatCents(toCents(order.totalAmount))}</TableCell>
                    <TableCell>
                      <Tag size="sm" type={order.status === 'arrived' ? 'green' : 'purple'}>
                        {order.status === 'arrived' ? 'Arrived' : 'Ordered'}
                      </Tag>
                    </TableCell>
                    <TableCell>
                      <div className="wg-order-actions">
                        <OrderInvoice order={order} purchases={members} actions={actions} />
                        {order.status === 'ordered' && (
                          <Button
                            kind="tertiary"
                            size="sm"
                            disabled={arrived.isPending}
                            onClick={() => arrived.mutate({ id: order.id, version: order.version })}
                          >
                            It arrived
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            {orders.data && orders.data.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={8}>No orders yet.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {(orders.data?.items.length ?? 0) > 10 && (
          <Pagination
            page={orderPage.page}
            pageSize={orderPage.pageSize}
            pageSizes={[10, 20, 50, 100]}
            totalItems={orders.data?.items.length ?? 0}
            onChange={({ page, pageSize }) => setOrderPage({ page, pageSize })}
          />
        )}
      </section>
    </div>
  );
}

/** The invoice of an order: hand it in, or how far its form is. */
function OrderInvoice({
  order,
  purchases,
  actions,
}: {
  order: WorkingGroupPurchaseOrder;
  purchases: readonly WorkingGroupPurchase[];
  actions: PurchaseActions;
}) {
  const open = purchases.find((purchase) => purchase.canHandInReceipt);
  if (open) {
    return (
      <Button kind="ghost" size="sm" onClick={() => actions.open(open, 'invoice')}>
        Hand in the invoice
      </Button>
    );
  }
  const { form } = order;
  if (form) {
    const { action, text } = nextForm(form);
    return action ? (
      <Button kind="ghost" size="sm" onClick={() => actions.forms.run(form, action)}>
        {formActionLabel(form, action)}
      </Button>
    ) : (
      <span>{form.status === 'done' ? 'Paid' : text}</span>
    );
  }
  return order.hasInvoice ? (
    <Link href={getDownloadWorkingGroupPurchaseOrderInvoiceUrl(order.id)} target="_blank" rel="noopener">
      Invoice
    </Link>
  ) : null;
}
