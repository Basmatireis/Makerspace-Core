import { useState, type ReactNode } from 'react';
import { Button, InlineNotification, Link } from '@carbon/react';
import { Add, TrashCan } from '@carbon/icons-react';
import { Link as RouterLink } from 'react-router-dom';
import type {
  WorkingGroupProject,
  WorkingGroupProjectItem,
  WorkingGroupProjectOffer,
  WorkingGroupPurchase,
} from '../../api/generated/models';
import {
  addWorkingGroupProjectPurchaseToPlan,
  deleteWorkingGroupProjectItem,
  deleteWorkingGroupProjectOffer,
  downloadWorkingGroupProjectOfferFile,
  getDownloadWorkingGroupProjectOfferFileUrl,
  setWorkingGroupProjectItemOffersWaiver,
} from '../../api/generated/working-groups/working-groups';
import { StackCard } from '../../app/components/CardList';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { formatMoney } from '../orders/formatting';
import { formatCents, toCents } from '../orders/money';
import { FilePreview } from './DialogShell';
import { amountCents } from './financeModel';
import { ItemDialog, OfferDialog } from './ProjectItemDialogs';
import { boardHint, budgetLabel, costPartition, missingOffers } from './projectModel';
import { AddPurchasesDialog, type PurchasePrefill } from './PurchaseDialogs';
import { PurchaseSubRow } from './PurchaseList';
import type { Viewer } from './purchaseModel';
import { PurchasePanel } from './PurchasePanel';
import { useDialogOpener } from './useDialogOpener';
import type { PurchaseActions } from './usePurchaseActions';
import { saveErrorText, taskErrorText, useWgMutation } from './useWgMutation';

type PlanDialog =
  | { kind: 'item'; item?: WorkingGroupProjectItem }
  | { kind: 'removeItem'; item: WorkingGroupProjectItem }
  | { kind: 'offer'; item: WorkingGroupProjectItem }
  | { kind: 'removeOffer' | 'showOffer'; offer: WorkingGroupProjectOffer }
  | { kind: 'buy'; prefill: PurchasePrefill };

const NOT_COUNTED = ['declined', 'returned'];

/** What the project is for, its cost plan with the offers, and what was bought for each item. */
export function ProjectPlan({
  project,
  purchases,
  canBuy,
  viewer,
  actions,
}: {
  project: WorkingGroupProject;
  purchases: readonly WorkingGroupPurchase[];
  canBuy: boolean;
  viewer: Viewer;
  actions: PurchaseActions;
}) {
  const dialog = useDialogOpener<PlanDialog>();
  const [selected, setSelected] = useState<string | null>(null);
  const toPlan = useWgMutation((purchaseId: string) => addWorkingGroupProjectPurchaseToPlan(project.id, purchaseId));
  const waive = useWgMutation(({ item, waived }: { item: WorkingGroupProjectItem; waived: boolean }) =>
    setWorkingGroupProjectItemOffersWaiver(project.id, item.id, { expectedVersion: project.version, waived }),
  );
  const error = saveErrorText(toPlan.error ?? waive.error) ?? actions.error;
  const writing = project.status === 'draft' || project.status === 'returned';
  const known = new Set(project.items.map((item) => item.id));
  const loose = purchases.filter((purchase) => !purchase.projectItemId || !known.has(purchase.projectItemId));
  const leftCents = writing ? undefined : toCents(project.totals.left);
  const hint = writing ? boardHint(project) : null;

  const list = (rows: readonly WorkingGroupPurchase[]) =>
    rows.length > 0 && (
      <ul className="wg-sublist wg-cplan__under">
        {rows.map((purchase) => (
          <PurchaseSubRow
            key={purchase.id}
            purchase={purchase}
            viewer={viewer}
            actions={actions}
            selected={selected === purchase.id}
            onSelect={(id) => setSelected(selected === id ? null : id)}
          />
        ))}
      </ul>
    );
  const detail = (rows: readonly WorkingGroupPurchase[]) => {
    const purchase = rows.find((entry) => entry.id === selected);
    return (
      purchase && (
        <div className="wg-cplan__detail">
          <PurchasePanel
            key={purchase.id}
            purchase={purchase}
            viewer={viewer}
            actions={actions}
            onClose={() => setSelected(null)}
          />
        </div>
      )
    );
  };
  const buy = (item: WorkingGroupProjectItem) => {
    const chosen = item.offers.find((offer) => offer.id === item.chosenOfferId);
    dialog.open({
      kind: 'buy',
      prefill: {
        projectId: project.id,
        projectItemId: item.id,
        item: item.text,
        link: item.link,
        quantity: item.quantity,
        priceCents: toCents(chosen?.price ?? item.unitPrice),
        offerId: chosen?.hasFile ? chosen.id : undefined,
        leftCents,
      },
    });
  };

  return (
    <StackCard
      title="Cost plan and purchases"
      action={
        <div className="wg-toolbar__actions">
          {project.canEdit && (
            <Button kind="ghost" size="sm" renderIcon={Add} onClick={() => dialog.open({ kind: 'item' })}>
              Add item
            </Button>
          )}
          {project.status === 'running' && canBuy && (
            <Button
              kind="ghost"
              size="sm"
              renderIcon={Add}
              onClick={() => dialog.open({ kind: 'buy', prefill: { projectId: project.id, leftCents } })}
            >
              Buy something
            </Button>
          )}
        </div>
      }
    >
      {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />}
      <p className="wg-goal">{project.goal || 'Nothing written yet.'}</p>
      <PlanFacts project={project} />
      {(project.status === 'running' || project.status === 'completed') && <PlanBar project={project} />}
      <ul className="wg-plan">
        {project.items.map((item) => {
          const own = purchases.filter((purchase) => purchase.projectItemId === item.id);
          const used = own
            .filter((purchase) => !NOT_COUNTED.includes(purchase.status))
            .reduce((sum, purchase) => sum + amountCents(purchase), 0);
          return (
            <li key={item.id}>
              <div className="wg-plan__row">
                <div className="wg-plan__what">
                  <strong>{item.text}</strong>
                  {item.quantity > 1 && (
                    <small>
                      {item.quantity} × {formatMoney(item.unitPrice)}
                    </small>
                  )}
                  {item.link && (
                    <Link href={item.link} target="_blank" rel="noopener noreferrer">
                      Shop
                    </Link>
                  )}
                </div>
                <span className="wg-plan__sum">{formatMoney(item.plannedAmount)}</span>
                <span className="wg-plan__do">
                  {project.canEdit && (
                    <Button
                      kind="ghost"
                      size="sm"
                      aria-label={`Edit ${item.text}`}
                      onClick={() => dialog.open({ kind: 'item', item })}
                    >
                      Edit
                    </Button>
                  )}
                  {project.canEdit && own.length === 0 && (
                    <Button
                      kind="ghost"
                      size="sm"
                      hasIconOnly
                      renderIcon={TrashCan}
                      iconDescription={`Remove ${item.text}`}
                      tooltipPosition="left"
                      onClick={() => dialog.open({ kind: 'removeItem', item })}
                    />
                  )}
                  {project.status === 'running' && canBuy && used < toCents(item.plannedAmount) && (
                    <Button kind="ghost" size="sm" aria-label={`Buy ${item.text}`} onClick={() => buy(item)}>
                      Buy
                    </Button>
                  )}
                </span>
              </div>
              {item.note && <p className="wg-muted wg-plan__note">{item.note}</p>}
              <Offers
                item={item}
                canEdit={project.canEdit}
                onAdd={() => dialog.open({ kind: 'offer', item })}
                onShow={(offer) => dialog.open({ kind: 'showOffer', offer })}
                onRemove={(offer) => dialog.open({ kind: 'removeOffer', offer })}
              >
                {viewer.finance && project.canEdit && (item.offersWaived || missingOffers(item) > 0) && (
                  <Button
                    kind="ghost"
                    size="sm"
                    disabled={waive.isPending}
                    onClick={() => waive.mutate({ item, waived: !item.offersWaived })}
                  >
                    {item.offersWaived ? 'Ask for three offers again' : 'Go without three offers'}
                  </Button>
                )}
              </Offers>
              {list(own)}
              {detail(own)}
            </li>
          );
        })}
        {project.items.length === 0 && <li className="wg-muted">No items yet.</li>}
        {loose.length > 0 && (
          <li>
            <p className="wg-muted">Not in the plan</p>
            {list(loose)}
            {detail(loose)}
            {project.canEdit &&
              loose
                .filter((purchase) => !NOT_COUNTED.includes(purchase.status))
                .map((purchase) => (
                  <Button
                    key={purchase.id}
                    kind="ghost"
                    size="sm"
                    renderIcon={Add}
                    disabled={toPlan.isPending}
                    onClick={() => toPlan.mutate(purchase.id)}
                  >
                    Add “{purchase.item}” to the plan
                  </Button>
                ))}
          </li>
        )}
        <li className="wg-plan__row wg-plan__row--total">
          <strong>Total</strong>
          <span className="wg-plan__sum">{formatMoney(project.totals.planned)}</span>
          <span />
        </li>
      </ul>
      {hint && <p className="wg-muted">{hint}</p>}
      {dialog.value && <PlanDialogs project={project} value={dialog.value} onClose={dialog.close} />}
    </StackCard>
  );
}

function PlanFacts({ project }: { project: WorkingGroupProject }) {
  return (
    <dl className="wg-facts">
      <div>
        <dt>Budget</dt>
        <dd>{budgetLabel(project)}</dd>
      </div>
      <div>
        <dt>Working group</dt>
        <dd>{project.groupName || 'None'}</dd>
      </div>
      {project.eventId && project.eventName && (
        <div>
          <dt>Event</dt>
          <dd>
            <Link as={RouterLink} to={`/events/${project.eventId}?tab=money`}>
              {project.eventName}
            </Link>
          </dd>
        </div>
      )}
      {project.people > 0 && (
        <div>
          <dt>People</dt>
          <dd>
            {project.people}
            {project.alcohol && ', with alcohol'}
          </dd>
        </div>
      )}
      {toCents(project.plannedIncome) > 0 && (
        <div>
          <dt>Expected income</dt>
          <dd>{formatMoney(project.plannedIncome)}</dd>
        </div>
      )}
    </dl>
  );
}

function PlanBar({ project }: { project: WorkingGroupProject }) {
  const { totals } = project;
  const part = costPartition(toCents(totals.planned), toCents(totals.spent), toCents(totals.inPurchases));
  const rest = part.over > 0 ? `${formatCents(part.over)} over the plan` : `${formatCents(part.notRequested)} left`;
  return (
    <>
      <div className="wg-pbar wg-pbar--thin" aria-hidden="true">
        <span className="wg-pbar__seg is-spent" style={{ flexGrow: part.spent / part.barTotal }} />
        <span className="wg-pbar__seg is-requested" style={{ flexGrow: part.requested / part.barTotal }} />
        <span className="wg-pbar__seg is-left" style={{ flexGrow: part.notRequested / part.barTotal }} />
      </div>
      <p className="wg-pbar__legend">
        <span>
          <i className="wg-dot is-spent" aria-hidden="true" />
          {formatCents(part.spent)} spent
        </span>
        <span>
          <i className="wg-dot is-requested" aria-hidden="true" />
          {formatCents(part.requested)} approved or asked for
        </span>
        <span>
          <i className="wg-dot is-left" aria-hidden="true" />
          {rest}
        </span>
      </p>
    </>
  );
}

/** The offers of an item in one line, with a place for each one still missing. */
function Offers({
  item,
  canEdit,
  onAdd,
  onShow,
  onRemove,
  children,
}: {
  item: WorkingGroupProjectItem;
  canEdit: boolean;
  onAdd: () => void;
  onShow: (offer: WorkingGroupProjectOffer) => void;
  onRemove: (offer: WorkingGroupProjectOffer) => void;
  children?: ReactNode;
}) {
  const missing = missingOffers(item);
  if (item.offers.length === 0 && !item.needsOffers && !item.offersWaived) return null;
  return (
    <div className="wg-offers">
      {item.offers.map((offer) => (
        <span key={offer.id} className={offer.id === item.chosenOfferId ? 'wg-offer is-chosen' : 'wg-offer'}>
          {offer.hasFile ? (
            <button type="button" className="cds--link wg-textbtn" onClick={() => onShow(offer)}>
              {offer.shop}
            </button>
          ) : (
            offer.shop
          )}{' '}
          {formatMoney(offer.price)}
          {offer.id === item.chosenOfferId && ' · chosen'}
          {canEdit && !item.chosenOfferId && (
            <button type="button" aria-label={`Remove the offer of ${offer.shop}`} onClick={() => onRemove(offer)}>
              <TrashCan size={16} />
            </button>
          )}
        </span>
      ))}
      {Array.from({ length: missing }, (_, index) =>
        canEdit ? (
          <button key={index} type="button" className="wg-offer is-missing" onClick={onAdd}>
            <Add size={16} />
            Offer
          </button>
        ) : (
          <span key={index} className="wg-offer is-missing">
            Missing
          </span>
        ),
      )}
      {item.offersWaived && <span className="wg-muted">Management does not need three offers here.</span>}
      {children}
    </div>
  );
}

function PlanDialogs({
  project,
  value,
  onClose,
}: {
  project: WorkingGroupProject;
  value: PlanDialog;
  onClose: () => void;
}) {
  const remove = useWgMutation(async () => {
    if (value.kind === 'removeItem') return deleteWorkingGroupProjectItem(project.id, value.item.id);
    if (value.kind === 'removeOffer') return deleteWorkingGroupProjectOffer(project.id, value.offer.id);
  });
  switch (value.kind) {
    case 'item':
      return <ItemDialog project={project} item={value.item} onClose={onClose} />;
    case 'offer':
      return <OfferDialog project={project} item={value.item} onClose={onClose} />;
    case 'buy':
      return <AddPurchasesDialog groups={[]} initialGroupId="" prefill={value.prefill} onClose={onClose} />;
    case 'showOffer':
      return (
        <FilePreview
          title={`Offer of ${value.offer.shop}`}
          cacheKey={`offer-${value.offer.id}`}
          load={(signal) => downloadWorkingGroupProjectOfferFile(project.id, value.offer.id, { signal })}
          downloadUrl={getDownloadWorkingGroupProjectOfferFileUrl(project.id, value.offer.id)}
          onClose={onClose}
        />
      );
    default:
      return (
        <DestructiveActionDialog
          open
          title={value.kind === 'removeItem' ? 'Remove item' : 'Remove offer'}
          fate="permanent"
          confirmLabel="Remove"
          pending={remove.isPending}
          error={remove.isError ? taskErrorText(remove.error, 'It could not be removed.') : undefined}
          onClose={onClose}
          onConfirm={() => remove.mutate(undefined, { onSuccess: onClose })}
        >
          <p>
            {value.kind === 'removeItem' ? value.item.text : `${value.offer.shop}, ${formatMoney(value.offer.price)}`}
          </p>
        </DestructiveActionDialog>
      );
  }
}
