import { useState } from 'react';
import { Button, Link as CarbonLink, NotificationActionButton } from '@carbon/react';
import {
  Add,
  ArrowRight,
  Currency,
  Document as DocumentIcon,
  Edit,
  Printer,
  Renew,
  TrashCan,
} from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  finalizeOrder,
  refreshOrderItem,
  removeOrderItem,
  setOrderItemPriceChange,
  setOrderPriceChange,
  setOrderPricingGroup,
} from '../../api/generated/orders/orders';
import type { Order, OrderItem, OrderPriceChange } from '../../api/generated/models';
import { FactTiles } from '../../app/components/Facts';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { PagePlaceholder } from '../../app/PagePlaceholder';
import { PageShell } from '../../app/PageShell';
import { ErrorState } from '../../app/PageState';
import { RefLink } from '../../app/RefLink';
import { RichNotification } from '../../app/RichNotification';
import { formatDate, formatDateTime, formatTime } from '../../app/dateTime';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { useNotify } from '../machinelogbook/shared/toasts';
import { AddItemModal, type AddItemKind } from './AddItemModal';
import { CorrectOrderModal } from './CorrectOrderModal';
import { DiscardReplacementDialog, useStartReplacement } from './OrderActions';
import { FinalizeOrderModal } from './FinalizeOrderModal';
import { addressLine } from '../users/personAddress';
import { PersonPhoto } from '../users/PersonPhoto';
import { InventoryItemModal } from './InventoryItemModal';
import { InvoiceSection } from './InvoiceSection';
import { customerKindLabel, methodLabel, requestStateLabel } from './labels';
import {
  acceptsCashAndCard,
  activeItems,
  canPrintReceipt,
  customerIdentity,
  customerLabel,
  invoiceRequestBlocker,
} from './logic';
import { formatCents, toCents } from './money';
import { useOperationKeys } from './operations';
import { BalanceCard } from './OrderCards';
import { AddJobsModal, CustomItemModal, EditOrderModal } from './OrderDialogs';
import { OrderErrorText } from './OrderErrorText';
import { OrderItemsTable } from './OrderItemsTable';
import { useOrderPaymentRows } from './paymentRows';
import { PaymentsSection } from './PaymentsSection';
import { orderQuery, useFinanceMutation } from './queries';
import { RecordPaymentModal } from './RecordPaymentModal';
import { RequestInvoiceModal } from './RequestInvoiceModal';
import { OrderStatusTag, RequestStateTag } from './status';
import './sales.scss';
import '../machinelogbook/shared/shared.scss';

type Dialog =
  | 'edit'
  | 'add'
  | 'jobs'
  | 'stock'
  | 'custom'
  | 'finalize'
  | 'pay'
  | 'checkout'
  | 'correct'
  | 'invoice'
  | 'discard'
  | null;
const crumbs = [{ label: 'Orders', to: '/orders' }];

export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const query = useQuery(orderQuery(orderId));
  if (query.isPending) return <PagePlaceholder label="Loading order" />;
  if (query.isError) {
    return (
      <PageShell title="Order" breadcrumbs={crumbs} width="wide">
        <ErrorState message="The order could not be loaded." onRetry={() => void query.refetch()} />
      </PageShell>
    );
  }
  return <OrderDetail key={query.data.id} order={query.data} />;
}

const scrollToInvoice = () =>
  document.getElementById('invoice')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

function OrderDetail({ order }: { order: Order }) {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const notify = useNotify();
  const key = useOperationKeys();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editing, setEditing] = useState<OrderItem | null>(null);
  const [removing, setRemoving] = useState<OrderItem | null>(null);
  const [unsaved, setUnsaved] = useState<string[]>([]);
  const close = () => setDialog(null);
  const can = (permission: PermissionId) => hasPermission(user, permission);
  const draft = order.status === 'draft';
  const items = activeItems(order);
  const canWrite = can(PermissionId.orderswrite);
  const canChangePrices = draft && canWrite && can(PermissionId.machine_jobsoverride_price);
  const canReadInventory = can(PermissionId.inventoryread);
  const canReadJobs = can(PermissionId.machine_jobsread);
  const canFinalize = can(PermissionId.ordersfinalize);
  const canReadPayments = can(PermissionId.paymentsread);
  const recorded = can(PermissionId.paymentsrecord) && canReadPayments;
  const canInvoiceManage =
    can(PermissionId.external_invoice_requestsmanage) && can(PermissionId.external_invoice_requestsread);
  const changed = items.filter((item) => item.sourceChanged);
  const original = useQuery({ ...orderQuery(order.replacesOrderId ?? ''), enabled: !!order.replacesOrderId && draft });
  const pendingId = order.pendingReplacementOrderId;
  const pending = useQuery({ ...orderQuery(pendingId ?? ''), enabled: !!pendingId && canWrite });
  const startReplacement = useStartReplacement();
  const replaceable =
    (order.status === 'finalized' || order.status === 'reversed') && !order.replacedByOrderId && !pendingId;
  const paymentRows = useOrderPaymentRows(order, canReadPayments);
  const outstanding = toCents(order.outstandingAmount);
  const hasRequest = !!order.activeExternalRequestId;
  const accepts = acceptsCashAndCard(order);

  const command = (action: string, extra: object = {}, version = order.version) => {
    const input = { expectedVersion: version, ...extra };
    return { ...input, operationKey: key(action, input) };
  };
  const mutation = useFinanceMutation(
    async (run: () => Promise<unknown>) => run(),
    () => close(),
  );
  const markUnsaved = (id: string, open: boolean) =>
    setUnsaved((current) => [...current.filter((entry) => entry !== id), ...(open ? [id] : [])]);
  const changeItemPrice = (item: OrderItem, change: OrderPriceChange | null) =>
    mutation.mutateAsync(() => setOrderItemPriceChange(order.id, item.id, { expectedVersion: order.version, change }));
  const changeTotal = (change: OrderPriceChange | null) =>
    mutation.mutateAsync(() => setOrderPriceChange(order.id, { expectedVersion: order.version, change }));
  const refreshChanged = () =>
    mutation.mutate(async () => {
      // Each refresh moves the order version on, so the next one is sent with the version the last one returned.
      let version = order.version;
      for (const item of changed)
        version = (await refreshOrderItem(order.id, item.id, command(`refresh-${item.id}`, {}, version))).version;
      notify({
        kind: 'success',
        title: changed.length === 1 ? 'Job refreshed' : 'Jobs refreshed',
        subtitle: 'The items now have the jobs’ current prices.',
      });
    });

  const draftBlockers = draft
    ? [
        items.length === 0 && 'Add at least one item.',
        changed.length > 0 &&
          `${changed.map((item) => item.snapshot?.displayId).join(', ')} changed since ${changed.length === 1 ? 'it was' : 'they were'} added. Refresh ${changed.length === 1 ? 'it' : 'them'} first.`,
        unsaved.some((id) => id === order.id || items.some((item) => item.id === id)) &&
          'Finish the changed price: it needs an amount and a reason.',
      ].filter((value): value is string => !!value)
    : [];

  // The primary action depends on where the order is in its life.
  let primary: { label: string; icon?: typeof Currency; disabled?: boolean; run: () => void } | null = null;
  if (draft && order.replacesOrderId)
    primary =
      canFinalize && can(PermissionId.ordersreverse) && original.data
        ? { label: 'Commit replacement…', disabled: draftBlockers.length > 0, run: () => setDialog('correct') }
        : null;
  else if (draft && canFinalize && recorded)
    primary = {
      label: 'Finalize and take payment',
      icon: Currency,
      disabled: draftBlockers.length > 0,
      run: () => setDialog('checkout'),
    };
  else if (draft && canFinalize)
    primary = { label: 'Finalize', disabled: draftBlockers.length > 0, run: () => setDialog('finalize') };
  else if (order.status === 'finalized' && outstanding > 0 && recorded && accepts)
    primary = { label: 'Record payment', icon: Currency, run: () => setDialog('pay') };
  else if (order.status === 'reversed' && order.replacedByOrderId)
    primary = {
      label: `Open ${order.replacedByOrderReference}`,
      run: () => void navigate(`/orders/${order.replacedByOrderId}`),
    };

  // Taking payment is optional: with payment rights "Finalize" stays available next to "Finalize and take payment".
  const finalizeWithoutPayment =
    draft && !order.replacesOrderId && canFinalize && recorded
      ? { label: 'Finalize', disabled: draftBlockers.length > 0, run: () => setDialog('finalize') }
      : null;
  const canPay = order.status === 'finalized' && outstanding > 0 && recorded && accepts;

  const blocker = invoiceRequestBlocker(order);
  const canRequestInvoice = order.status === 'finalized' && canInvoiceManage && blocker === null;
  const invoiceAction =
    order.status !== 'finalized'
      ? null
      : order.latestExternalRequestId
        ? { label: 'View invoice', run: scrollToInvoice }
        : canRequestInvoice && outstanding === 0
          ? { label: 'Request invoice', run: () => setDialog('invoice') }
          : null;
  const state = order.activeExternalRequestState;
  const stateLabel = (requestStateLabel[state as keyof typeof requestStateLabel] ?? state ?? '').toLowerCase();
  const notice =
    hasRequest && !accepts && order.status === 'finalized' && outstanding > 0
      ? `${order.activeExternalRequestReference} is ${stateLabel}: cash and card can no longer be added. An issued invoice settles the balance by itself.`
      : null;

  const lastPayment = paymentRows.find((row) => row.payment && !row.reversal)?.payment;
  const attention = order.attention ?? [];
  const sourceChanged = attention.some((entry) => entry.code === 'source_changed');
  const invoiceOpen = attention.some((entry) => entry.code === 'invoice_request_open');
  const addable = draft && canWrite;
  const openAdd = (kind: AddItemKind) => {
    setEditing(null);
    setDialog(kind === 'job' ? 'jobs' : kind === 'stock' ? 'stock' : 'custom');
  };

  return (
    <PageShell
      className="sales-page"
      title={order.reference}
      titleAdornment={
        <span className="sales-inline">
          <OrderStatusTag order={order} />
          {order.latestExternalRequestState && <RequestStateTag state={order.latestExternalRequestState} size="md" />}
        </span>
      }
      width="wide"
      breadcrumbs={crumbs}
      actions={
        <>
          {draft && canWrite && order.replacesOrderId && (
            <Button kind="danger--tertiary" renderIcon={TrashCan} onClick={() => setDialog('discard')}>
              Discard replacement
            </Button>
          )}
          {draft && canWrite && (
            <Button kind="secondary" renderIcon={Edit} onClick={() => setDialog('edit')}>
              Edit order
            </Button>
          )}
          {replaceable && canWrite && (
            <Button
              kind="secondary"
              renderIcon={Renew}
              disabled={startReplacement.busy}
              onClick={() => startReplacement.start(order)}
            >
              Replace
            </Button>
          )}
          {canPrintReceipt(order) && canReadPayments && (
            <Button
              kind="tertiary"
              renderIcon={Printer}
              data-guide="order-receipt"
              onClick={() => void navigate(`/orders/${order.id}/receipt`)}
            >
              Print receipt
            </Button>
          )}
          {invoiceAction && (
            <Button kind="secondary" renderIcon={DocumentIcon} onClick={invoiceAction.run}>
              {invoiceAction.label}
            </Button>
          )}
          {finalizeWithoutPayment && (
            <Button kind="secondary" disabled={finalizeWithoutPayment.disabled} onClick={finalizeWithoutPayment.run}>
              {finalizeWithoutPayment.label}
            </Button>
          )}
          {primary && (
            <Button
              kind="primary"
              renderIcon={primary.icon}
              disabled={primary.disabled}
              data-guide="order-primary"
              onClick={primary.run}
            >
              {primary.label}
            </Button>
          )}
        </>
      }
    >
      <div className="sales-stack">
        {order.replacesOrderId && draft && (
          <RichNotification kind="info" title="This draft replaces an order">
            <RefLink reference={order.replacesOrderReference ?? ''} id={order.replacesOrderId} kind="order" />. Change
            the items as needed, then commit the replacement. The original is reversed at that moment and its payments
            move over.
          </RichNotification>
        )}
        {pendingId && (
          <RichNotification kind="info" title="Replacement in progress">
            <RefLink reference={order.pendingReplacementOrderReference ?? ''} id={pendingId} kind="order" /> will
            replace this order when you commit it.
            <span className="sales-notice-inline-actions">
              <NotificationActionButton inline onClick={() => void navigate(`/orders/${pendingId}`)}>
                Continue
              </NotificationActionButton>
              {canWrite && pending.data && (
                <NotificationActionButton inline onClick={() => setDialog('discard')}>
                  Discard
                </NotificationActionButton>
              )}
            </span>
          </RichNotification>
        )}
        {order.replacedByOrderId && (
          <RichNotification kind="info" title="This order was replaced">
            <RefLink reference={order.replacedByOrderReference ?? ''} id={order.replacedByOrderId} kind="order" /> is
            charged now. This order no longer counts; its payments moved over.
          </RichNotification>
        )}
        {order.replacesOrderId && !draft && (
          <RichNotification kind="info" title="This order replaces another one">
            <RefLink reference={order.replacesOrderReference ?? ''} id={order.replacesOrderId} kind="order" />. Payments
            that were already made moved over to this order.
          </RichNotification>
        )}
        {attention.length > 0 && (
          <RichNotification kind="warning" title="Needs attention">
            {attention.map((entry) => entry.message).join(' · ')}
            {sourceChanged &&
              !draft &&
              ' The order keeps the original charge; to change it, use Correct order in the order’s menu on the Orders list.'}
            {((sourceChanged && draft && canWrite) || canPay || invoiceOpen) && (
              <span className="sales-notice-actions">
                {sourceChanged && draft && canWrite && (
                  <Button
                    kind="ghost"
                    size="sm"
                    renderIcon={Renew}
                    disabled={mutation.isPending}
                    onClick={refreshChanged}
                  >
                    Refresh prices from the jobs
                  </Button>
                )}
                {canPay && (
                  <Button kind="ghost" size="sm" renderIcon={Add} onClick={() => setDialog('pay')}>
                    Take payment
                  </Button>
                )}
                {invoiceOpen && (
                  <Button kind="ghost" size="sm" renderIcon={ArrowRight} onClick={scrollToInvoice}>
                    Review invoice
                  </Button>
                )}
              </span>
            )}
          </RichNotification>
        )}
        {draftBlockers.length > 0 && (
          <RichNotification kind="warning" title="Before you can continue">
            {draftBlockers.join(' ')}
          </RichNotification>
        )}
        {mutation.error && (
          <RichNotification kind="error" title="That did not work">
            <OrderErrorText error={mutation.error} order={order} />
          </RichNotification>
        )}

        <div data-guide="order-facts">
          <FactTiles
            label="Order facts"
            items={[
              {
                label: order.status === 'reversed' ? 'Total (reversed)' : 'Total',
                value: formatCents(toCents(order.totalAmount)),
                helper:
                  order.netCharge !== order.totalAmount
                    ? `Net charge ${formatCents(toCents(order.netCharge))} after reversal`
                    : `${items.length} ${items.length === 1 ? 'item' : 'items'}${draft ? ' · prices not frozen yet' : ''}`,
              },
              {
                label: 'Paid',
                value: formatCents(toCents(order.settledAmount)),
                helper: lastPayment
                  ? `${methodLabel(lastPayment.method)} · ${formatDateTime(lastPayment.occurredAt)}`
                  : 'No payment yet',
              },
              {
                label: 'Outstanding',
                value: draft ? '—' : formatCents(outstanding),
                helper: draft ? 'Finalize to charge' : outstanding > 0 ? 'Net charge minus payments' : 'Settled',
              },
              {
                label: 'Created',
                value: formatDate(order.createdAt),
                helper: [
                  [formatTime(order.createdAt), order.createdBy && `by ${order.createdBy.displayName}`]
                    .filter(Boolean)
                    .join(' '),
                  order.updatedAt !== order.createdAt && `changed ${formatDateTime(order.updatedAt)}`,
                ]
                  .filter(Boolean)
                  .join(' · '),
              },
              {
                label: 'Customer',
                media: order.customer?.kind === 'person' && (
                  <PersonPhoto person={customerIdentity(order)} personId={order.customer.id} />
                ),
                value: order.customer ? (
                  <CarbonLink as={Link} to={`/orders?customer=${order.customer.id}`}>
                    {customerLabel(order)}
                  </CarbonLink>
                ) : (
                  customerLabel(order)
                ),
                helper: addressLine(customerIdentity(order)) ?? customerKindLabel(order.customerKind),
              },
            ]}
          />
        </div>

        <div className="sales-detail">
          <div className="sales-stack">
            <OrderItemsTable
              order={order}
              editable={addable}
              busy={mutation.isPending}
              canReadInventory={canReadInventory}
              action={
                addable ? (
                  <Button kind="primary" size="md" renderIcon={Add} onClick={() => setDialog('add')}>
                    Add item
                  </Button>
                ) : undefined
              }
              onChangePrice={canChangePrices ? changeItemPrice : undefined}
              onUnsavedChange={markUnsaved}
              onRefresh={(item) =>
                mutation.mutate(async () => {
                  await refreshOrderItem(order.id, item.id, command(`refresh-${item.id}`));
                  notify({
                    kind: 'success',
                    title: 'Job refreshed',
                    subtitle: 'The item now has the job’s current price.',
                  });
                })
              }
              onRemove={(item) => {
                mutation.reset();
                setRemoving(item);
              }}
              onEdit={(item) => {
                setEditing(item);
                setDialog(item.kind === 'inventory_item' ? 'stock' : 'custom');
              }}
            />
            {canReadPayments && (
              <PaymentsSection
                order={order}
                rows={paymentRows}
                notice={notice}
                action={
                  canPay ? (
                    <Button kind="primary" size="md" renderIcon={Add} onClick={() => setDialog('pay')}>
                      Record
                    </Button>
                  ) : undefined
                }
              />
            )}
            <InvoiceSection order={order} />
          </div>
          <div className="sales-stack">
            <BalanceCard
              order={order}
              rows={paymentRows}
              canReadPrices={can(PermissionId.pricingread)}
              busy={mutation.isPending}
              onPaysAs={
                canChangePrices
                  ? (pricingGroupId) =>
                      mutation.mutate(() =>
                        setOrderPricingGroup(order.id, { expectedVersion: order.version, pricingGroupId }),
                      )
                  : undefined
              }
              onChangeTotal={canChangePrices ? changeTotal : undefined}
              onUnsavedChange={markUnsaved}
              action={
                canPay ? (
                  <Button kind="ghost" size="sm" renderIcon={Add} onClick={() => setDialog('pay')}>
                    Take payment
                  </Button>
                ) : canRequestInvoice && outstanding === 0 && !order.latestExternalRequestId ? (
                  <Button kind="ghost" size="sm" renderIcon={Add} onClick={() => setDialog('invoice')}>
                    Request an invoice
                  </Button>
                ) : undefined
              }
            />
          </div>
        </div>
      </div>

      {dialog === 'edit' && <EditOrderModal order={order} onClose={close} onSaved={() => undefined} />}
      {dialog === 'add' && (
        <AddItemModal
          order={order}
          canJobs={canReadJobs}
          canStock={canReadInventory}
          onClose={close}
          onChoose={openAdd}
        />
      )}
      {dialog === 'jobs' && <AddJobsModal order={order} onClose={close} />}
      {dialog === 'stock' && <InventoryItemModal order={order} item={editing} onClose={close} />}
      {dialog === 'custom' && <CustomItemModal order={order} item={editing} onClose={close} />}
      {dialog === 'pay' && (
        <RecordPaymentModal
          order={order}
          mode="record"
          onClose={close}
          onRequestInvoice={canRequestInvoice ? () => setDialog('invoice') : undefined}
        />
      )}
      {dialog === 'checkout' && (
        <RecordPaymentModal
          order={order}
          mode="checkout"
          onClose={close}
          onRequestInvoice={canInvoiceManage ? () => setDialog('invoice') : undefined}
        />
      )}
      {dialog === 'invoice' && <RequestInvoiceModal order={order} onClose={close} />}
      <DiscardReplacementDialog
        draft={dialog === 'discard' ? (draft ? order : (pending.data ?? null)) : null}
        leave={draft}
        onClose={close}
      />
      {dialog === 'correct' && !order.replacesOrderId && (
        <CorrectOrderModal
          order={order}
          canReversePayments={can(PermissionId.paymentsreverse) && canReadPayments}
          canCarry={canFinalize && recorded}
          onClose={close}
        />
      )}
      {dialog === 'correct' && order.replacesOrderId && original.data && (
        <CorrectOrderModal
          order={original.data}
          canReversePayments={can(PermissionId.paymentsreverse) && canReadPayments}
          canCarry={canFinalize && recorded}
          onClose={close}
        />
      )}
      {dialog === 'finalize' && (
        <FinalizeOrderModal
          order={order}
          pending={mutation.isPending}
          error={mutation.error}
          onClose={close}
          onConfirm={() =>
            mutation.mutate(async () => {
              await finalizeOrder(order.id, command('finalize'));
              notify({ kind: 'success', title: `${order.reference} finalized` });
            })
          }
        />
      )}
      <DestructiveActionDialog
        open={!!removing}
        title="Remove item from draft?"
        fate="permanent"
        confirmLabel="Remove item"
        pending={mutation.isPending}
        error={mutation.error?.message}
        onClose={() => {
          setRemoving(null);
          mutation.reset();
        }}
        onConfirm={() =>
          mutation.mutate(async () => {
            await removeOrderItem(order.id, removing!.id, command(`remove-${removing!.id}`));
            setRemoving(null);
          })
        }
      >
        <p>
          {removing?.description} will be removed from this draft and excluded from its total. Other items are
          unchanged.
        </p>
      </DestructiveActionDialog>
    </PageShell>
  );
}
