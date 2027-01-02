import { useRef, useState } from 'react';
import { Button, InlineNotification, Link, OverflowMenu, OverflowMenuItem } from '@carbon/react';
import { Link as RouterLink } from 'react-router-dom';
import type { WorkingGroupPurchase } from '../../api/generated/models';
import {
  downloadWorkingGroupPurchaseAttachment,
  downloadWorkingGroupPurchaseReceipt,
  getDownloadWorkingGroupPurchaseAttachmentUrl,
  getDownloadWorkingGroupPurchaseReceiptUrl,
  uploadWorkingGroupPurchaseAttachment,
} from '../../api/generated/working-groups/working-groups';
import { DetailPanel } from '../../app/components/DetailPanel';
import { Fact, FactsGrid } from '../../app/components/Facts';
import { formatMoney } from '../orders/formatting';
import { formatCents } from '../orders/money';
import { FilePreview } from './DialogShell';
import { ACCEPTED_FILES, COUNTS_LABEL, amountCents, countsAs, fileHeaders, fileProblem } from './financeModel';
import { FormExtras, TextButton } from './FormExtras';
import { FORM_NAME, HTU_ADDRESS } from './formModel';
import { LinkedTasks } from './LinkParts';
import { PanelHead } from './PanelHead';
import { nextPurchase, purchaseSteps, type Viewer } from './purchaseModel';
import { firstName, personName } from './taskModel';
import { useDialogOpener } from './useDialogOpener';
import type { PurchaseActions } from './usePurchaseActions';
import { saveErrorText, useWgMutation } from './useWgMutation';
import { Quote, Way } from './Way';

/** The detail panel of a purchase: its way with the next step on it, then the facts. Keyed by the purchase. */
export function PurchasePanel({
  purchase,
  viewer,
  actions,
  onClose,
}: {
  purchase: WorkingGroupPurchase;
  viewer: Viewer;
  actions: PurchaseActions;
  onClose?: () => void;
}) {
  const preview = useDialogOpener<'receipt' | 'offer'>();
  const next = nextPurchase(purchase, viewer);
  const { form } = purchase;
  const sentBack = purchase.status === 'returned' || purchase.status === 'declined';
  const actual = purchase.actualTotal && purchase.actualTotal !== purchase.estimatedTotal;
  const hasMenu = purchase.canEdit || purchase.canDelete || viewer.finance;

  return (
    <DetailPanel className="wg-panel">
      <PanelHead
        label={['Purchase', purchase.groupName].filter(Boolean).join(' · ')}
        title={purchase.item}
        meta={[`${purchase.quantity} × ${formatMoney(purchase.unitPrice)}`, personName(purchase.requester)]}
        actions={
          hasMenu && (
            <OverflowMenu aria-label="More actions" iconDescription="More actions" flipped size="md">
              {purchase.canEdit && !sentBack && (
                <OverflowMenuItem itemText="Edit" onClick={() => actions.open(purchase, 'edit')} />
              )}
              {viewer.finance && (
                <OverflowMenuItem itemText="Remove personal data…" onClick={() => actions.open(purchase, 'redact')} />
              )}
              {purchase.canDelete && (
                <OverflowMenuItem
                  itemText={purchase.status === 'approved' ? 'Not needed any more' : 'Delete'}
                  isDelete
                  onClick={() => actions.open(purchase, 'delete')}
                />
              )}
            </OverflowMenu>
          )
        }
        onClose={onClose}
      />
      {actions.error && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={actions.error} />
      )}
      <p className="wg-bigsum">
        {formatCents(amountCents(purchase))}
        <small>{actual ? `${formatMoney(purchase.estimatedTotal)} planned` : COUNTS_LABEL[countsAs(purchase)]}</small>
      </p>
      <Way steps={purchaseSteps(purchase)}>
        {form?.answerReason && form.status !== 'done' && (form.status === 'returned' || form.status === 'declined') ? (
          <Quote text={form.answerReason} by="HTU" />
        ) : sentBack && purchase.declineReason ? (
          <Quote text={purchase.declineReason} />
        ) : (
          <p>{next.text}</p>
        )}
        {purchase.status === 'approved' && next.mine && purchase.how !== 'central' && (
          <p className="wg-muted">
            {purchase.how === 'self'
              ? 'Use your own name and address on the invoice. HTU must not appear on it.'
              : `Address on the invoice: ${HTU_ADDRESS}. Your name must not appear on it.`}
          </p>
        )}
        <div className="wg-panel__actions">
          {next.action && (
            <Button
              kind={next.mine ? 'primary' : 'tertiary'}
              size="md"
              disabled={actions.busy}
              onClick={() => next.action && actions.run(purchase, next.action)}
            >
              {actions.label(purchase, next.action)}
            </Button>
          )}
          {purchase.canDecline && (
            <>
              <Button kind="tertiary" size="md" onClick={() => actions.open(purchase, 'return')}>
                Ask for a change
              </Button>
              <Button kind="danger--ghost" size="md" onClick={() => actions.open(purchase, 'decline')}>
                Decline
              </Button>
            </>
          )}
          {sentBack && purchase.canDelete && (
            <Button kind="danger--ghost" size="md" onClick={() => actions.open(purchase, 'delete')}>
              Delete
            </Button>
          )}
          {form && <FormExtras form={form} actions={actions.forms} />}
        </div>
      </Way>
      <FactsGrid columns={2}>
        <Fact label="Who pays">
          {purchase.how === 'self'
            ? `${firstName(purchase.requester)} pays and gets the money back`
            : purchase.how === 'direct'
              ? 'HTU pays the invoice'
              : 'Management orders it'}
        </Fact>
        {purchase.projectId && (
          <Fact label="Project">
            <Link as={RouterLink} to={`/working-groups/projects/${purchase.projectId}`}>
              {purchase.projectTitle || 'Its project'}
            </Link>
          </Fact>
        )}
        {purchase.link && /^https?:\/\//i.test(purchase.link) && (
          <Fact label="Shop">
            <Link href={purchase.link} target="_blank" rel="noopener noreferrer">
              {safeHost(purchase.link)}
            </Link>
          </Fact>
        )}
        {purchase.how === 'central' && ['ordered', 'received'].includes(purchase.status) && (
          <Fact label="Delivery">
            {purchase.status === 'received' ? (
              'Arrived'
            ) : purchase.canMarkArrived && next.action !== 'arrived' ? (
              <TextButton onClick={() => actions.run(purchase, 'arrived')}>It arrived</TextButton>
            ) : (
              'On its way'
            )}
          </Fact>
        )}
        {form?.canDownload && (
          <Fact label="Form for HTU">
            <TextButton onClick={() => actions.forms.open([form], 'show')}>{FORM_NAME[form.kind].de}</TextButton>
          </Fact>
        )}
        {purchase.hasReceipt && (
          <Fact label="Invoice">
            <TextButton onClick={() => preview.open('receipt')}>Show the invoice</TextButton>
          </Fact>
        )}
        <OfferFact purchase={purchase} onShow={() => preview.open('offer')} />
      </FactsGrid>
      {purchase.groupId && <LinkedTasks section groupId={purchase.groupId} tasks={purchase.linkedTasks} />}
      {preview.value === 'receipt' && (
        <FilePreview
          title="Invoice"
          cacheKey={`receipt-${purchase.id}-${purchase.version}`}
          load={(signal) => downloadWorkingGroupPurchaseReceipt(purchase.id, { signal })}
          downloadUrl={getDownloadWorkingGroupPurchaseReceiptUrl(purchase.id)}
          onClose={preview.close}
        />
      )}
      {preview.value === 'offer' && (
        <FilePreview
          title="Offer or cart"
          cacheKey={`offer-${purchase.id}-${purchase.version}`}
          load={(signal) => downloadWorkingGroupPurchaseAttachment(purchase.id, { signal })}
          downloadUrl={getDownloadWorkingGroupPurchaseAttachmentUrl(purchase.id)}
          onClose={preview.close}
        />
      )}
    </DetailPanel>
  );
}

/** The offer or cart: shown when there is one, and attached or replaced while the purchase can still change. */
function OfferFact({ purchase, onShow }: { purchase: WorkingGroupPurchase; onShow: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const attach = useWgMutation((file: File) =>
    uploadWorkingGroupPurchaseAttachment(purchase.id, file, { headers: fileHeaders(file) }),
  );
  const canAttach = purchase.canEdit && purchase.status !== 'approved';
  if (!purchase.hasAttachment && !canAttach) return null;
  const error = problem ?? saveErrorText(attach.error);
  return (
    <Fact label="Offer or cart" helper={error}>
      <span className="wg-links">
        {purchase.hasAttachment && <TextButton onClick={onShow}>Show the file</TextButton>}
        {canAttach && (
          <TextButton onClick={() => input.current?.click()}>
            {purchase.hasAttachment ? 'Replace' : 'Attach a file'}
          </TextButton>
        )}
      </span>
      <input
        ref={input}
        type="file"
        className="wg-visually-hidden"
        tabIndex={-1}
        accept={ACCEPTED_FILES}
        aria-label="Offer or cart file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          const refused = fileProblem(file);
          setProblem(refused);
          if (!refused) attach.mutate(file);
        }}
      />
    </Fact>
  );
}

function safeHost(link: string): string {
  try {
    return new URL(link).host;
  } catch {
    return link;
  }
}
