import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Button, InlineNotification, RadioButton, RadioButtonGroup, TextInput } from '@carbon/react';
import {
  Add,
  ArrowDown,
  ArrowRight,
  Checkmark,
  Document as DocumentIcon,
  Edit,
  Money,
  Printer,
  Purchase,
  Time,
} from '@carbon/icons-react';
import {
  checkoutOrder,
  finalizeOrder,
  setOrderPriceChange,
  setOrderPricingGroup,
} from '../../api/generated/orders/orders';
import { recordOrderPayment } from '../../api/generated/payments/payments';
import type { Order, OrderPriceChange, PaymentInput } from '../../api/generated/models';
import { DateTimeInput } from '../../app/DateInput';
import { instantToZonedDateTimeValue, isZonedDateTimeValue, zonedDateTimeValueToISO } from '../../app/dateTime';
import { DecimalField } from '../../app/DecimalField';
import { RichNotification } from '../../app/RichNotification';
import { useNotify } from '../machinelogbook/shared/toasts';
import { editKeys } from './editKeys';
import { methodLabel, requestStateLabel } from './labels';
import { acceptsCashAndCard, activeItems, canPrintReceipt, invoiceRequestBlocker } from './logic';
import { formatCents, fromCents, moneyInputText, parseMoneyInput, toCents } from './money';
import { useOperationKeys } from './operations';
import { AmountRows, PaysAs } from './OrderCards';
import { OrderErrorText } from './OrderErrorText';
import type { Unapplied } from './OrderItems';
import type { PaymentRow } from './paymentRows';
import {
  changedCents,
  priceChangeText,
  priceDraft,
  priceDraftComplete,
  samePriceDraft,
  typedChange,
  type PriceDraft,
} from './priceChange';
import { EditBar, PriceChangeFields } from './PriceChangeFields';
import { useFinanceMutation } from './queries';

type Way = 'cash' | 'card' | 'invoice' | 'later';
type WayOption = { way: Way; label: string; helper: string; icon: ComponentType<{ size?: number }> };

/** What the signed-in person may do with the order. The server checks it again. */
export type FlowRights = {
  changePrices: boolean;
  readPrices: boolean;
  finalize: boolean;
  readPayments: boolean;
  recordPayments: boolean;
  requestInvoices: boolean;
  commitReplacement: boolean;
};

/** Banknotes above an amount, after the exact amount, for the change calculator. */
const notes = (due: number) => [due, ...[500, 1000, 2000, 5000, 10000, 20000].filter((note) => note > due).slice(0, 3)];

/** The terminal entered last, so that it is not typed for every card payment. It is gone when the app is reloaded. */
let lastTerminal = '';

/** One step of the flow: done steps fold to one line, later ones show only their name. */
function Step({
  number,
  title,
  state,
  summary,
  action,
  children,
}: {
  number: number;
  title: string;
  state: 'done' | 'current' | 'upcoming';
  summary?: string;
  /** What a click on the folded step does. */
  action?: { label: string; expanded?: boolean; run: () => void };
  children?: ReactNode;
}) {
  const head = (
    <>
      <span className="order-step__title">{title}</span>
      {state === 'done' && summary && <span className="order-step__summary">{summary}</span>}
    </>
  );
  return (
    <li className={`order-step order-step--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
      <span className="order-step__marker" aria-hidden="true">
        {state === 'done' ? <Checkmark /> : number}
      </span>
      {action ? (
        <button type="button" className="order-step__head" aria-expanded={action.expanded} onClick={action.run}>
          {head}
          <span className="order-step__action">{action.label}</span>
        </button>
      ) : (
        <div className="order-step__head">{head}</div>
      )}
      {(state === 'current' || action?.expanded) && children && <div className="order-step__body">{children}</div>}
    </li>
  );
}

function NextButton({ onClick, children = 'Next' }: { onClick: () => void; children?: ReactNode }) {
  return (
    <Button className="order-flow__next" size="md" renderIcon={ArrowDown} data-guide="order-next" onClick={onClick}>
      {children}
    </Button>
  );
}

/**
 * From the price to the receipt, worked from top to bottom: price, method, payment, receipt. Nothing is charged before
 * the payment step: there a draft is finalized together with its payment. The draft of a replacement ends with
 * committing it instead. Render it with a key of the order's status, so that it starts anew once that changes.
 */
export function OrderFlow({
  order,
  rows,
  rights,
  unapplied,
  ready,
  onCommitReplacement,
  onRequestInvoice,
  onPrint,
}: {
  order: Order;
  rows: PaymentRow[];
  rights: FlowRights;
  unapplied: Unapplied;
  /** Whether nothing stands in the way of the next step; otherwise it shows what does. */
  ready: () => boolean;
  onCommitReplacement: () => void;
  /** Opens the form with the recipient. */
  onRequestInvoice: () => void;
  onPrint: () => void;
}) {
  const notify = useNotify();
  const key = useOperationKeys();
  const draft = order.status === 'draft';
  const items = activeItems(order);
  const total = toCents(order.totalAmount);
  const due = draft ? total : toCents(order.outstandingAmount);
  const settled = toCents(order.settledAmount);
  const settledUp = !draft && due <= 0;
  const accepts = acceptsCashAndCard(order);
  const waiting = !draft && !settledUp && !accepts;
  const replacement = draft && !!order.replacesOrderId;

  const record = rights.recordPayments && accepts && due > 0;
  const invoice = draft
    ? rights.recordPayments && rights.requestInvoices && due > 0 && order.customerKind !== 'anonymous'
    : rights.requestInvoices && invoiceRequestBlocker(order) === null;
  const ways: WayOption[] = [
    ...(record
      ? [
          { way: 'cash' as const, label: 'Cash', helper: 'With change calculator', icon: Money },
          { way: 'card' as const, label: 'Card', helper: 'On the card terminal', icon: Purchase },
        ]
      : []),
    ...(invoice ? [{ way: 'invoice' as const, label: 'Invoice', helper: 'Written by wiRef', icon: DocumentIcon }] : []),
    ...(draft
      ? [
          total > 0
            ? { way: 'later' as const, label: 'Pay later', helper: 'Finalize now, payment stays open', icon: Time }
            : { way: 'later' as const, label: 'No payment', helper: 'There is nothing to pay', icon: Checkmark },
        ]
      : []),
  ];

  const [chosen, setChosen] = useState(draft ? 1 : 2);
  const [shown, setShown] = useState(false);
  const step = settledUp ? 4 : waiting ? 3 : items.length === 0 && draft ? 1 : chosen;
  const [picked, setPicked] = useState<Way | null>(null);
  const option = ways.find((entry) => entry.way === picked) ?? ways[0];
  const way = option?.way;
  const list = useRef<HTMLOListElement>(null);
  const moved = useRef(false);
  const goTo = (next: number) => {
    moved.current = true;
    setChosen(next);
  };
  // The next thing to fill in or press gets the focus, so the steps work from the keyboard too.
  useEffect(() => {
    if (moved.current)
      list.current
        ?.querySelector<HTMLElement>(
          '.order-step--current .order-step__body :is(input:checked, input:not([type="radio"]), button)',
        )
        ?.focus();
    moved.current = false;
  }, [step]);

  // The payment
  const [amount, setAmount] = useState<string | null>(null);
  const [given, setGiven] = useState('');
  const [terminal, setTerminal] = useState(lastTerminal);
  const [reference, setReference] = useState('');
  const [time, setTime] = useState(() => instantToZonedDateTimeValue(new Date()));
  const [earlier, setEarlier] = useState(false);
  const [checked, setChecked] = useState(false);
  const pays = way === 'cash' || way === 'card';
  const part = amount === null ? due : parseMoneyInput(amount);
  const amountError =
    part === null || part <= 0 ? 'Enter an amount above 0' : part > due ? `At most ${formatCents(due)}` : null;
  const tendered = given.trim() ? parseMoneyInput(given) : null;
  const givenError =
    way !== 'cash' || !given.trim()
      ? null
      : tendered === null
        ? 'Enter the amount handed over, for example 20'
        : part !== null && tendered < part
          ? `${formatCents(part - tendered)} missing`
          : null;
  const back = part !== null && tendered !== null ? tendered - part : 0;
  const terminalError = way === 'card' && !terminal.trim() ? 'Enter the terminal or provider' : null;
  const referenceError = way === 'card' && !reference.trim() ? 'Enter the reference from the slip' : null;
  const timeError = isZonedDateTimeValue(time) ? null : 'Enter a valid date and time';
  const problem = pays && !!(amountError || givenError || terminalError || referenceError || timeError);

  const run = useFinanceMutation(
    async () => {
      const version = { expectedVersion: order.version };
      if (way === 'later') return finalizeOrder(order.id, { ...version, operationKey: key('finalize', version) });
      const payments: PaymentInput[] = pays
        ? [
            {
              method: way,
              amount: fromCents(part!),
              occurredAt: zonedDateTimeValueToISO(time),
              ...(way === 'card' ? { externalSource: terminal.trim(), externalReference: reference.trim() } : {}),
            },
          ]
        : [];
      if (draft) {
        const input = { ...version, payments };
        return checkoutOrder(order.id, { ...input, operationKey: key('checkout', input) });
      }
      const input = { ...version, payment: payments[0] };
      return recordOrderPayment(order.id, { ...input, operationKey: key('payment', input) });
    },
    () => {
      if (way === 'card') lastTerminal = terminal.trim();
      const rest = pays ? due - part! : 0;
      notify({
        kind: 'success',
        title: pays ? `${formatCents(part!)} recorded` : `${order.reference} finalized`,
        subtitle:
          way === 'invoice'
            ? 'Check the recipient to request the invoice from wiRef.'
            : rest > 0
              ? `${formatCents(rest)} still to pay.`
              : undefined,
      });
      if (way === 'invoice') onRequestInvoice();
      setChosen(2);
      setPicked(null);
      setAmount(null);
      setGiven('');
      setReference('');
      setEarlier(false);
      setChecked(false);
    },
  );
  const toPayment = () => {
    setTime(instantToZonedDateTimeValue(new Date()));
    setEarlier(false);
    setChecked(false);
    run.reset();
    goTo(3);
  };
  const pay = () => {
    setChecked(true);
    if (run.isPending || !ready() || problem) return;
    // A finalized order needs nothing but the recipient for its invoice.
    if (way === 'invoice' && !draft) onRequestInvoice();
    else run.mutate(undefined);
  };
  const does = {
    cash: `records ${formatCents(part ?? 0)} in cash`,
    card: `records ${formatCents(part ?? 0)} by card`,
    invoice: 'opens the invoice request',
    later: '',
  };
  const effect = !way
    ? ''
    : way === 'later'
      ? 'Next finalizes the order. Prices and items freeze.'
      : draft && way === 'invoice'
        ? 'Next finalizes the order and opens the invoice request.'
        : draft
          ? `Next ${does[way]} and finalizes the order.`
          : `Next ${does[way]}.`;

  const stateOf = (number: number) => (number < step ? 'done' : number === step ? 'current' : 'upcoming');
  const stale = draft ? items.filter((item) => item.sourceChanged) : [];
  const hints = (
    <>
      {stale.length > 0 && (
        <InlineNotification
          className="order-edit__asked"
          kind="warning"
          lowContrast
          hideCloseButton
          title={`${stale.map((item) => item.snapshot?.displayId).join(', ')} changed`}
          subtitle={`Refresh ${stale.length === 1 ? 'it' : 'them'} from the job first.`}
        />
      )}
      {unapplied.asked && unapplied.ids.length > 0 && (
        <InlineNotification
          kind="warning"
          lowContrast
          hideCloseButton
          title="A change is not applied yet"
          subtitle="Apply or cancel it first."
        />
      )}
    </>
  );
  const methods = [
    ...new Set(
      rows.flatMap((row) => (row.payment && !row.reversal && !row.reversedBy ? [methodLabel(row.payment.method)] : [])),
    ),
  ];
  const requestState = order.activeExternalRequestState;
  const requestLine = order.activeExternalRequestId
    ? `Invoice ${order.activeExternalRequestReference} is ${(requestStateLabel[requestState as keyof typeof requestStateLabel] ?? requestState ?? '').toLowerCase()}.`
    : null;
  const printable = rights.readPayments && canPrintReceipt(order);

  return (
    <section className="stack-card order-flow" aria-label="From price to receipt" data-guide="order-flow">
      <div>
        <p className="sales-hero">{formatCents(settledUp ? total : due)}</p>
        <p className="sales-secondary">
          {settledUp
            ? total > 0
              ? 'Paid'
              : 'No payment due'
            : settled > 0
              ? `Still to pay, ${formatCents(settled)} of ${formatCents(total)} paid`
              : 'To pay'}
        </p>
      </div>
      <ol className="order-steps" ref={list}>
        <Step
          number={1}
          title="Price"
          state={stateOf(1)}
          summary={[formatCents(total), order.change && priceChangeText(order.change)].filter(Boolean).join(', ')}
          action={
            step === 1
              ? undefined
              : draft
                ? { label: 'Change', run: () => goTo(1) }
                : { label: shown ? 'Hide' : 'Show', expanded: shown, run: () => setShown(!shown) }
          }
        >
          {draft && items.length === 0 ? (
            <p className="sales-secondary">Add the first item to the list.</p>
          ) : (
            <>
              <Price order={order} rights={rights} unapplied={unapplied} />
              {draft && hints}
              {draft &&
                (rights.finalize ? (
                  <NextButton onClick={() => ready() && goTo(2)} />
                ) : (
                  <p className="sales-secondary">Finalizing orders needs a permission you do not have.</p>
                ))}
            </>
          )}
        </Step>
        {replacement ? (
          <Step number={2} title="Replacement" state={stateOf(2)}>
            <p className="sales-secondary">
              {order.replacesOrderReference} is reversed and its payments move over to this order.
            </p>
            {hints}
            {rights.commitReplacement ? (
              <NextButton onClick={() => ready() && onCommitReplacement()}>Commit replacement…</NextButton>
            ) : (
              <p className="sales-secondary">Committing it needs the permission to reverse orders.</p>
            )}
          </Step>
        ) : (
          <>
            <Step
              number={2}
              title="Method"
              state={stateOf(2)}
              summary={
                settledUp ? methods.join(' and ') || undefined : waiting ? methodLabel('external') : option?.label
              }
              action={step === 3 && !waiting ? { label: 'Change', run: () => goTo(2) } : undefined}
            >
              {requestLine && <p className="sales-secondary">{requestLine}</p>}
              {option ? (
                <>
                  <div data-guide="pay-method">
                    <RadioButtonGroup
                      legendText="Payment method"
                      name={`order-way-${order.id}`}
                      orientation="vertical"
                      labelPosition="left"
                      className="order-ways"
                      valueSelected={option.way}
                      onChange={(value) => setPicked(value as Way)}
                    >
                      {ways.map(({ way: value, label, helper, icon: Icon }) => (
                        <RadioButton
                          key={value}
                          id={`order-way-${value}`}
                          value={value}
                          labelText={
                            <span className="order-ways__label">
                              <Icon size={20} />
                              <span className="sales-cell">
                                <strong>{label}</strong>
                                <span className="sales-secondary">{helper}</span>
                              </span>
                            </span>
                          }
                        />
                      ))}
                    </RadioButtonGroup>
                  </div>
                  <NextButton onClick={toPayment} />
                </>
              ) : (
                <p className="sales-secondary">Recording payments needs a permission you do not have.</p>
              )}
            </Step>
            <Step number={3} title="Payment" state={stateOf(3)} summary={settledUp ? formatCents(settled) : undefined}>
              {waiting ? (
                <p className="sales-secondary">
                  {requestLine} Cash and card can no longer be added; the order counts as paid once the invoice is
                  issued.
                </p>
              ) : (
                <>
                  {way === 'cash' && (
                    <div className="order-pay" data-guide="pay-amount">
                      <DecimalField
                        size="sm"
                        id="order-pay-given"
                        labelText="Handed over (optional, €)"
                        value={given}
                        invalid={!!givenError}
                        invalidText={givenError}
                        onChange={setGiven}
                      />
                      <div className="order-pay__notes" role="group" aria-label="Quick amounts handed over">
                        {notes(part && part > 0 ? part : due).map((note, index) => (
                          <Button key={note} kind="tertiary" size="sm" onClick={() => setGiven(moneyInputText(note))}>
                            {index === 0 ? 'Exact' : `€${note / 100}`}
                          </Button>
                        ))}
                      </div>
                      {back > 0 && (
                        <dl className="sales-summary sales-summary--amounts order-pay__back" aria-live="polite">
                          <div className="sales-summary__total">
                            <dt>Change to give back</dt>
                            <dd>{formatCents(back)}</dd>
                          </div>
                        </dl>
                      )}
                    </div>
                  )}
                  {way === 'card' && (
                    <>
                      <TextInput
                        size="sm"
                        id="order-pay-terminal"
                        labelText="Terminal or provider"
                        value={terminal}
                        invalid={checked && !!terminalError}
                        invalidText={terminalError}
                        onChange={(event) => setTerminal(event.target.value)}
                      />
                      <TextInput
                        size="sm"
                        id="order-pay-reference"
                        labelText="Reference from the slip"
                        helperText="Record only a payment the terminal has already confirmed."
                        value={reference}
                        invalid={checked && !!referenceError}
                        invalidText={referenceError}
                        onChange={(event) => setReference(event.target.value)}
                      />
                    </>
                  )}
                  {pays && (
                    <>
                      {amount !== null && (
                        <DecimalField
                          size="sm"
                          id="order-pay-amount"
                          labelText={`Amount now, of ${formatCents(due)}`}
                          helperText="The rest stays open."
                          value={amount}
                          invalid={!!amountError}
                          invalidText={amountError}
                          onChange={setAmount}
                        />
                      )}
                      {earlier && (
                        <div>
                          <DateTimeInput
                            id="order-pay-time"
                            labelText="Paid at"
                            value={time}
                            onChange={setTime}
                            required
                          />
                          {timeError && <p className="sales-field-error">{timeError}</p>}
                        </div>
                      )}
                      {(amount === null || !earlier) && (
                        <div className="order-flow__options">
                          {amount === null && (
                            <Button kind="ghost" size="sm" onClick={() => setAmount(moneyInputText(due))}>
                              Pay only a part
                            </Button>
                          )}
                          {!earlier && (
                            <Button kind="ghost" size="sm" onClick={() => setEarlier(true)}>
                              Paid earlier
                            </Button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                  {way === 'invoice' && (
                    <p className="sales-secondary">
                      wiRef writes the invoice. The order counts as paid once it is issued.
                    </p>
                  )}
                  {way === 'later' && total > 0 && (
                    <p className="sales-secondary">The order stays open until someone records the payment here.</p>
                  )}
                  {run.error && (
                    <RichNotification kind="error" title="Not saved">
                      <OrderErrorText error={run.error} order={order} />
                    </RichNotification>
                  )}
                  {hints}
                  <p className="sales-secondary">{effect}</p>
                  <NextButton onClick={pay}>{run.isPending ? 'Saving…' : 'Next'}</NextButton>
                </>
              )}
            </Step>
            <Step number={4} title="Receipt" state={stateOf(4)}>
              {printable ? (
                <Button
                  className="order-flow__next"
                  size="md"
                  renderIcon={Printer}
                  data-guide="order-receipt"
                  onClick={onPrint}
                >
                  Print receipt
                </Button>
              ) : (
                <p className="sales-secondary">
                  {settled > 0
                    ? 'Printing receipts needs the permission to read payments.'
                    : 'Nothing was paid, so there is no receipt.'}
                </p>
              )}
              {invoice && !order.latestExternalRequestId && (
                <div className="order-flow__options">
                  <Button kind="ghost" size="sm" renderIcon={Add} onClick={onRequestInvoice}>
                    Request an invoice
                  </Button>
                </div>
              )}
            </Step>
          </>
        )}
      </ol>
      {waiting && printable && (
        <div className="order-flow__options">
          <Button kind="ghost" size="sm" renderIcon={ArrowRight} onClick={onPrint}>
            Print receipt
          </Button>
        </div>
      )}
    </section>
  );
}

/** Price group, items and the change of the total. Read only once the order is finalized. */
function Price({ order, rights, unapplied }: { order: Order; rights: FlowRights; unapplied: Unapplied }) {
  const editable = order.status === 'draft' && rights.changePrices;
  const { mark } = unapplied;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => priceDraft(order.change));
  const [checked, setChecked] = useState(false);
  const items = toCents(order.itemsAmount);
  const total = toCents(order.totalAmount);
  const asked = unapplied.asked && unapplied.ids.includes(order.id);
  useEffect(() => () => mark(order.id, false), [mark, order.id]);
  const close = () => {
    mark(order.id, false);
    setEditing(false);
    setChecked(false);
  };
  const save = useFinanceMutation(
    (change: OrderPriceChange | null) => setOrderPriceChange(order.id, { expectedVersion: order.version, change }),
    close,
  );
  const group = useFinanceMutation((pricingGroupId: string | null) =>
    setOrderPricingGroup(order.id, { expectedVersion: order.version, pricingGroupId }),
  );
  const type = (next: PriceDraft) => {
    setDraft(next);
    mark(order.id, !samePriceDraft(next, priceDraft(order.change)));
  };
  const apply = () => {
    setChecked(true);
    if (samePriceDraft(draft, priceDraft(order.change))) close();
    else if (priceDraftComplete(draft) && !save.isPending) save.mutate(typedChange(draft));
  };
  return (
    <>
      <dl className="sales-summary sales-summary--amounts">
        {rights.readPrices && (editable || order.pricingGroupId) && (
          <div className="sales-summary__field">
            <dt>Price group</dt>
            <dd>
              <PaysAs order={order} busy={group.isPending} onChange={editable ? group.mutate : undefined} />
            </dd>
          </div>
        )}
        <AmountRows order={order} items={items} total={total} />
        <div className="sales-summary__total">
          <dt>Total</dt>
          <dd>{formatCents(total)}</dd>
        </div>
      </dl>
      {group.error && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Price group not changed"
          subtitle={group.error.message}
        />
      )}
      {editable &&
        (editing ? (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- one listener for the fields inside, the group itself is never focused
          <div
            className="order-edit order-edit--total"
            role="group"
            aria-label="Change the total"
            onKeyDown={editKeys(apply, close)}
          >
            <PriceChangeFields
              id="order-total"
              label="Discount or extra"
              draft={draft}
              checked={checked || asked}
              onChange={type}
            />
            <EditBar
              order={order}
              before={total}
              after={changedCents(items, typedChange(draft))}
              asked={asked}
              pending={save.isPending}
              error={save.error}
              onApply={apply}
              onCancel={close}
            />
          </div>
        ) : (
          <div className="order-flow__options">
            <Button
              kind="ghost"
              size="sm"
              renderIcon={Edit}
              onClick={() => {
                setDraft(priceDraft(order.change));
                save.reset();
                setEditing(true);
              }}
            >
              Change the total
            </Button>
          </div>
        ))}
    </>
  );
}
