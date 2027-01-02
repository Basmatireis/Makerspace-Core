import { useCallback, useState } from 'react';
import { Button, Link as CarbonLink, NotificationActionButton } from '@carbon/react';
import { ArrowRight, Document as DocumentIcon, Edit, Printer, Renew, TrashCan } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { refreshOrderItem } from '../../api/generated/orders/orders';
import type { Order, OrderItem } from '../../api/generated/models';
import { FactTiles } from '../../app/components/Facts';
import { PagePlaceholder } from '../../app/PagePlaceholder';
import { PageShell } from '../../app/PageShell';
import { ErrorState } from '../../app/PageState';
import { RefLink } from '../../app/RefLink';
import { RichNotification } from '../../app/RichNotification';
import { formatDate, formatTime } from '../../app/dateTime';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { useNotify } from '../machinelogbook/shared/toasts';
import { CorrectOrderModal } from './CorrectOrderModal';
import { DiscardReplacementDialog, useStartReplacement } from './OrderActions';
import { addressLine } from '../users/personAddress';
import { PersonPhoto } from '../users/PersonPhoto';
import { InvoiceSection } from './InvoiceSection';
import { customerKindLabel, requestStateLabel } from './labels';
import { acceptsCashAndCard, activeItems, canPrintReceipt, customerIdentity, customerLabel } from './logic';
import { toCents } from './money';
import { useOperationKeys } from './operations';
import { ClosedOrderCard } from './OrderCards';
import { EditOrderModal } from './OrderDialogs';
import { OrderErrorText } from './OrderErrorText';
import { OrderFlow } from './OrderFlow';
import { OrderItems, type Unapplied } from './OrderItems';
import { useOrderPaymentRows } from './paymentRows';
import { PaymentsSection } from './PaymentsSection';
import { orderQuery, useFinanceMutation } from './queries';
import { RequestInvoiceModal } from './RequestInvoiceModal';
import { OrderStatusTag, RequestStateTag } from './status';
import './sales.scss';
import './orderPage.scss';
import '../machinelogbook/shared/shared.scss';

type Dialog = 'edit' | 'correct' | 'invoice' | 'discard' | null;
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
  const [unappliedIds, setUnappliedIds] = useState<string[]>([]);
  const [asked, setAsked] = useState(false);
  const close = () => setDialog(null);
  const can = (permission: PermissionId) => hasPermission(user, permission);
  const draft = order.status === 'draft';
  const items = activeItems(order);
  const canWrite = can(PermissionId.orderswrite);
  const canChangePrices = draft && canWrite && can(PermissionId.machine_jobsoverride_price);
  const canReadInventory = can(PermissionId.inventoryread);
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
  const mutation = useFinanceMutation(async (run: () => Promise<unknown>) => run());
  const mark = useCallback((id: string, unapplied: boolean) => {
    setUnappliedIds((current) =>
      current.includes(id) === unapplied
        ? current
        : unapplied
          ? [...current, id]
          : current.filter((entry) => entry !== id),
    );
    if (!unapplied) setAsked(false);
  }, []);
  const unapplied: Unapplied = { ids: unappliedIds, asked, mark };
  /** Whether the order can go on; otherwise the page shows and scrolls to what is not applied or refreshed yet. */
  const ready = () => {
    if (unappliedIds.length === 0 && changed.length === 0) return true;
    setAsked(unappliedIds.length > 0);
    requestAnimationFrame(() =>
      document.querySelector('.order-edit__asked')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }),
    );
    return false;
  };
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

  const state = order.activeExternalRequestState;
  const stateLabel = (requestStateLabel[state as keyof typeof requestStateLabel] ?? state ?? '').toLowerCase();
  const notice =
    hasRequest && !accepts && order.status === 'finalized' && outstanding > 0
      ? `${order.activeExternalRequestReference} is ${stateLabel}: cash and card can no longer be added. An issued invoice settles the balance by itself.`
      : null;

  const attention = order.attention ?? [];
  const sourceChanged = attention.some((entry) => entry.code === 'source_changed');
  const invoiceOpen = attention.some((entry) => entry.code === 'invoice_request_open');
  const print = () => void navigate(`/orders/${order.id}/receipt`);
  const closed = order.status === 'cancelled' || order.status === 'reversed';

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
              Edit customer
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
          {/* Once everything is paid the last step of the flow prints the receipt. */}
          {canPrintReceipt(order) && canReadPayments && outstanding > 0 && accepts && (
            <Button kind="tertiary" renderIcon={Printer} onClick={print}>
              Print receipt
            </Button>
          )}
          {order.status === 'finalized' && order.latestExternalRequestId && (
            <Button kind="secondary" renderIcon={DocumentIcon} onClick={scrollToInvoice}>
              View invoice
            </Button>
          )}
          {order.status === 'reversed' && order.replacedByOrderId && (
            <Button renderIcon={ArrowRight} onClick={() => void navigate(`/orders/${order.replacedByOrderId}`)}>
              Open {order.replacedByOrderReference}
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
            {((sourceChanged && draft && canWrite) || invoiceOpen) && (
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
                {invoiceOpen && (
                  <Button kind="ghost" size="sm" renderIcon={ArrowRight} onClick={scrollToInvoice}>
                    Review invoice
                  </Button>
                )}
              </span>
            )}
          </RichNotification>
        )}
        {mutation.error && (
          <RichNotification kind="error" title="That did not work">
            <OrderErrorText error={mutation.error} order={order} />
          </RichNotification>
        )}

        <div className="order-facts" data-guide="order-facts">
          <FactTiles
            label="Order facts"
            items={[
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
              {
                label: 'Created',
                value: formatDate(order.createdAt),
                helper: [formatTime(order.createdAt), order.createdBy && `by ${order.createdBy.displayName}`]
                  .filter(Boolean)
                  .join(' '),
              },
              { label: 'Last changed', value: formatDate(order.updatedAt), helper: formatTime(order.updatedAt) },
            ]}
          />
        </div>

        <div className="sales-detail">
          <div className="sales-stack">
            <OrderItems
              order={order}
              editable={draft && canWrite}
              canChangePrices={canChangePrices}
              canReadInventory={canReadInventory}
              canReadJobs={can(PermissionId.machine_jobsread)}
              refreshing={mutation.isPending}
              onRefresh={(item: OrderItem) =>
                mutation.mutate(async () => {
                  await refreshOrderItem(order.id, item.id, command(`refresh-${item.id}`));
                  notify({
                    kind: 'success',
                    title: 'Job refreshed',
                    subtitle: 'The item now has the job’s current price.',
                  });
                })
              }
              unapplied={unapplied}
            />
            {canReadPayments && (paymentRows.length > 0 || notice) && (
              <PaymentsSection order={order} rows={paymentRows} notice={notice} />
            )}
            <InvoiceSection order={order} />
          </div>
          {closed ? (
            <ClosedOrderCard order={order} rows={paymentRows} />
          ) : (
            <OrderFlow
              key={order.status}
              order={order}
              rows={paymentRows}
              rights={{
                changePrices: canChangePrices,
                readPrices: can(PermissionId.pricingread),
                finalize: canFinalize,
                readPayments: canReadPayments,
                recordPayments: recorded,
                requestInvoices: canInvoiceManage,
                commitReplacement: canFinalize && can(PermissionId.ordersreverse) && !!original.data,
              }}
              unapplied={unapplied}
              ready={ready}
              onCommitReplacement={() => setDialog('correct')}
              onRequestInvoice={() => setDialog('invoice')}
              onPrint={print}
            />
          )}
        </div>
      </div>

      {dialog === 'edit' && <EditOrderModal order={order} onClose={close} onSaved={() => undefined} />}
      {dialog === 'invoice' && <RequestInvoiceModal order={order} onClose={close} />}
      <DiscardReplacementDialog
        draft={dialog === 'discard' ? (draft ? order : (pending.data ?? null)) : null}
        leave={draft}
        onClose={close}
      />
      {dialog === 'correct' && order.replacesOrderId && original.data && (
        <CorrectOrderModal
          order={original.data}
          canReversePayments={can(PermissionId.paymentsreverse) && canReadPayments}
          canCarry={canFinalize && recorded}
          onClose={close}
        />
      )}
    </PageShell>
  );
}
