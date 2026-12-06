import { useMemo, useState } from 'react';
import { Button, InlineNotification, Link as CarbonLink, Select, SelectItem, Tag } from '@carbon/react';
import { Add, ArrowRight, Checkmark, ErrorFilled } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { LinkedTasks } from './LinkParts';
import type {
  WorkingGroupProject,
  WorkingGroupProjectItem,
  WorkingGroupProjectPaidFrom,
  WorkingGroupPurchase,
} from '../../api/generated/models';
import {
  addWorkingGroupProjectPurchaseToPlan,
  downloadWorkingGroupProjectRequestPdf,
  getDownloadWorkingGroupProjectRequestPdfUrl,
  markWorkingGroupProjectAdvanceReceived,
  previewWorkingGroupProjectRequest,
  sendWorkingGroupProjectToWiRef,
  setWorkingGroupProjectPaidFrom,
  submitWorkingGroupProject,
} from '../../api/generated/working-groups/working-groups';
import { PageShell } from '../../app/PageShell';
import { ErrorState, InlineLoadingState } from '../../app/PageState';
import { formatDate } from '../../app/dateTime';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { formatMoney } from '../orders/formatting';
import { formatCents, toCents } from '../orders/money';
import { ApproveDialog } from './ApproveDialog';
import {
  CompleteDialog,
  ItemDialog,
  ProjectDialog,
  ReasonDialog,
  SendToWiRefDialog,
  WiRefDecisionDialog,
} from './ProjectDialogs';
import { ProjectItemPanel, ProjectStepper, ReasonBlock } from './ProjectParts';
import {
  PAID_FROM_LABEL,
  PROJECT_STATUS_LABEL,
  PROJECT_STATUS_TAG,
  checklistRows,
  costPartition,
  dateRange,
  isEndState,
  itemCaption,
  itemStatus,
  paidFromLabel,
  requestAttachments,
  who,
} from './projectModel';
import { projectOptions } from './projectQueries';
import { AddPurchasesDialog, FilePreview, type PurchasePrefill } from './PurchaseDialogs';
import { PurchasePanel } from './PurchasePanel';
import { amountCents, stageOf } from './financeModel';
import { financeRulesOptions, purchasesOptions } from './financeQueries';
import { actsAsGroupLead, canManageWorkingGroups, workingGroupsOptions } from './queries';
import { firstName, formatDateOnly } from './taskModel';
import { useDialogOpener } from './useDialogOpener';
import { saveErrorText, useWgMutation } from './useWgMutation';
import './workinggroups.scss';

const CRUMBS = [
  { label: 'Working groups', to: '/working-groups' },
  { label: 'Projects', to: '/working-groups/projects' },
];

const HISTORY_LABEL: Record<string, string> = {
  paid_from: 'Paid from changed',
  advance_received: 'Advance arrived',
  wiref_request_sent: 'Request sent to the WiRef',
  offers_waived: 'Exception to three offers',
  offers_required: 'Three offers required again',
};

export function ProjectPage() {
  const { projectId = '' } = useParams();
  const query = useQuery(projectOptions(projectId));
  if (query.isPending) {
    return (
      <PageShell title="Project" breadcrumbs={CRUMBS}>
        <InlineLoadingState label="Loading the project" />
      </PageShell>
    );
  }
  if (query.isError) {
    return (
      <PageShell title="Project" breadcrumbs={CRUMBS}>
        <ErrorState title="Project unavailable" message="It does not exist or you may not see it." />
      </PageShell>
    );
  }
  return <ProjectView project={query.data} />;
}

type Selection = { kind: 'item' | 'purchase'; id: string } | null;

function ProjectView({ project }: { project: WorkingGroupProject }) {
  const me = useCurrentUser();
  const finance = hasPermission(me, PermissionId.working_group_financesmanage);
  const groups = useQuery(workingGroupsOptions);
  const rules = useQuery(financeRulesOptions);
  const purchasesQuery = useQuery(purchasesOptions({ groupId: project.groupId }));
  const group = groups.data?.items.find((entry) => entry.id === project.groupId);
  const purchases = useMemo(
    () => (purchasesQuery.data?.items ?? []).filter((purchase) => purchase.projectId === project.id),
    [purchasesQuery.data, project.id],
  );
  const [selected, setSelected] = useState<Selection>(null);
  const edit = useDialogOpener();
  const addItem = useDialogOpener();
  const approve = useDialogOpener();
  const reason = useDialogOpener<'return' | 'decline' | 'wiref-decline'>();
  const wiref = useDialogOpener();
  const sendSigned = useDialogOpener();
  const complete = useDialogOpener();
  const buy = useDialogOpener<PurchasePrefill | 'plain'>();
  const preview = useDialogOpener();
  const sentPdf = useDialogOpener();

  const draftLike = project.status === 'draft' || project.status === 'returned';
  const canPlan = project.canEdit || (finance && !isEndState(project));
  const canBuyItem =
    (Boolean(group?.isMember) || canManageWorkingGroups(me)) &&
    (project.status === 'running' || (draftLike && project.canSubmit));
  const submit = useWgMutation(() => submitWorkingGroupProject(project.id, { expectedVersion: project.version }));
  const toPlan = useWgMutation((purchaseId: string) => addWorkingGroupProjectPurchaseToPlan(project.id, purchaseId));
  const sendWiRef = useWgMutation(() =>
    sendWorkingGroupProjectToWiRef(project.id, { expectedVersion: project.version }),
  );
  const advance = useWgMutation(() =>
    markWorkingGroupProjectAdvanceReceived(project.id, { expectedVersion: project.version }),
  );
  const paidFrom = useWgMutation((value: WorkingGroupProjectPaidFrom) =>
    setWorkingGroupProjectPaidFrom(project.id, { expectedVersion: project.version, paidFrom: value }),
  );
  const actionError = saveErrorText(submit.error ?? toPlan.error ?? sendWiRef.error ?? advance.error ?? paidFrom.error);

  const rows = checklistRows(project);
  const checklist = project.checklist;
  const byItem = (itemId: string) => purchases.filter((purchase) => purchase.projectItemId === itemId);
  const loose = purchases.filter(
    (purchase) => !purchase.projectItemId || !project.items.some((i) => i.id === purchase.projectItemId),
  );
  const spent = toCents(project.totals.spent);
  const inPurchases = toCents(project.totals.inPurchases);
  const planned = toCents(project.totals.planned);
  const { requested, notRequested, over, barTotal } = costPartition(planned, spent, inPurchases);
  const selectedItem = selected?.kind === 'item' ? project.items.find((item) => item.id === selected.id) : undefined;
  const selectedPurchase = selected?.kind === 'purchase' ? purchases.find((p) => p.id === selected.id) : undefined;

  const makePurchase = (item: WorkingGroupProjectItem) => {
    const chosen = item.offers.find((offer) => offer.id === item.chosenOfferId);
    buy.open({
      projectId: project.id,
      projectItemId: item.id,
      item: item.text,
      link: item.link,
      priceCents: toCents(chosen?.price ?? item.plannedAmount),
      offerId: chosen?.hasFile ? chosen.id : undefined,
    });
  };

  const attachments = requestAttachments(project);
  const history = [...project.history].reverse();

  const planted = (item: WorkingGroupProjectItem) => {
    const active = byItem(item.id).filter((p) => p.status !== 'declined');
    const got = active.reduce((sum, p) => sum + amountCents(p), 0);
    const rest = toCents(item.plannedAmount) - got;
    const caption =
      active.length === 0
        ? 'No purchase yet'
        : rest > 0
          ? `${formatCents(rest)} not requested yet`
          : rest < 0
            ? `${formatCents(-rest)} over the plan`
            : 'Plan used up';
    return { got, caption };
  };
  const paidFromNote = !project.paidFrom
    ? 'Set when the project is approved'
    : project.paidFrom === 'external'
      ? 'Does not use the group budget'
      : `${formatMoney(project.totals.planned)} planned`;
  const advanceNote = project.advanceRequested
    ? project.advanceStatus === 'received'
      ? 'Arrived'
      : 'Asked for'
    : 'Not asked for';
  const detail = (key: string) =>
    selectedItem && key === `item:${selectedItem.id}` ? (
      <div className="wg-cplan__detail">
        <ProjectItemPanel
          key={selectedItem.id}
          project={project}
          item={selectedItem}
          purchases={byItem(selectedItem.id)}
          canPlan={canPlan}
          canBuy={canBuyItem}
          canWaive={finance && !isEndState(project)}
          onBuy={makePurchase}
          onGone={() => setSelected(null)}
        />
      </div>
    ) : selectedPurchase && key === `purchase:${selectedPurchase.id}` ? (
      <div className="wg-cplan__detail">
        <PurchasePanel
          key={selectedPurchase.id}
          me={me.person.id}
          isLead={actsAsGroupLead(me, group)}
          finance={finance}
          purchase={selectedPurchase}
          inline
          onGone={() => setSelected(null)}
        />
      </div>
    ) : null;
  const subRow = (purchase: WorkingGroupPurchase) => (
    <div key={purchase.id}>
      <PurchaseSubRow
        purchase={purchase}
        picked={selected?.kind === 'purchase' && selected.id === purchase.id}
        onSelect={() => setSelected({ kind: 'purchase', id: purchase.id })}
      />
      {detail(`purchase:${purchase.id}`)}
    </div>
  );

  return (
    <PageShell title={project.title} width="wide" breadcrumbs={CRUMBS}>
      {actionError && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={actionError} />
      )}

      <div className="wg-pj-grid">
        <div className="wg-pj-main">
          <section className="wg-tile wg-phead" aria-label="Project">
            <div className="wg-phead__id">
              <p className="wg-label">Project · {project.groupName}</p>
              <div className="wg-phead__title">
                <h2>{project.title}</h2>
                <Tag size="md" type={PROJECT_STATUS_TAG[project.status]}>
                  {PROJECT_STATUS_LABEL[project.status]}
                </Tag>
              </div>
              <p className="wg-muted">
                {[who(project), dateRange(project, formatDateOnly), paidFromLabel(project)].filter(Boolean).join(' · ')}
              </p>
            </div>
            <ProjectStepper project={project} />
          </section>
          <section className="wg-tile" aria-label="Cost plan and purchases">
            <div className="wg-pj-cardhead">
              <h3>Cost plan and purchases</h3>
              <div className="wg-toolbar__actions">
                {canPlan && (
                  <Button
                    kind={canBuyItem ? 'tertiary' : 'primary'}
                    size="md"
                    renderIcon={Add}
                    onClick={() => addItem.open(true)}
                  >
                    Add item
                  </Button>
                )}
                {canBuyItem && (
                  <Button kind="primary" size="md" renderIcon={Add} onClick={() => buy.open({ projectId: project.id })}>
                    Add purchases
                  </Button>
                )}
              </div>
            </div>
            <div
              className="wg-pbar"
              role="img"
              aria-label={`Spent ${formatCents(spent)}, requested or approved ${formatCents(requested)}, ${
                over > 0 ? `over plan ${formatCents(over)}` : `not requested yet ${formatCents(notRequested)}`
              }`}
            >
              <span className="wg-pbar__seg is-spent" style={{ flexGrow: spent / barTotal }} />
              <span className="wg-pbar__seg is-requested" style={{ flexGrow: requested / barTotal }} />
              <span className="wg-pbar__seg is-left" style={{ flexGrow: notRequested / barTotal }} />
            </div>
            <p className="wg-pbar__legend">
              <span>
                <i className="wg-dot is-spent" aria-hidden="true" />
                Spent <strong>{formatCents(spent)}</strong>
              </span>
              <span>
                <i className="wg-dot is-requested" aria-hidden="true" />
                Requested or approved <strong>{formatCents(requested)}</strong>
              </span>
              <span>
                <i className="wg-dot is-left" aria-hidden="true" />
                {over > 0 ? (
                  <>
                    Over plan <strong>{formatCents(over)}</strong>
                  </>
                ) : (
                  <>
                    Not requested yet <strong>{formatCents(notRequested)}</strong>
                  </>
                )}
              </span>
            </p>

            {project.items.length === 0 && loose.length === 0 ? (
              <p className="wg-empty">No items yet.</p>
            ) : (
              <div className="wg-cplan">
                <div className="wg-cplan__row wg-cplan__row--head" aria-hidden="true">
                  <span>Item</span>
                  <span>Planned</span>
                  <span>Purchases</span>
                  <span>Status</span>
                </div>
                {project.items.map((item) => {
                  const itemPurchases = byItem(item.id);
                  const status = itemStatus(item, itemPurchases);
                  const { got, caption } = planted(item);
                  const picked = selected?.kind === 'item' && selected.id === item.id;
                  const offers = itemCaption(item, rules.data?.offersThreshold);
                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        className={`wg-cplan__row${picked ? ' is-selected' : ''}`}
                        aria-pressed={picked}
                        onClick={() => setSelected(picked ? null : { kind: 'item', id: item.id })}
                      >
                        <span>
                          <strong>{item.text}</strong>
                          <small>{[offers, caption].filter(Boolean).join(' · ')}</small>
                        </span>
                        <span>
                          <strong>{formatMoney(item.plannedAmount)}</strong>
                        </span>
                        <span>{itemPurchases.length > 0 ? formatCents(got) : '–'}</span>
                        <span>
                          <Tag size="sm" type={status.tag}>
                            {status.label}
                          </Tag>
                        </span>
                      </button>
                      {detail(`item:${item.id}`)}
                      {itemPurchases.map(subRow)}
                    </div>
                  );
                })}
                {loose.length > 0 && (
                  <div>
                    <p className="wg-cplan__group">Not in the plan</p>
                    <p className="wg-muted wg-cplan__hint">
                      {canPlan
                        ? 'These purchases belong to the project but to no line of the cost plan, so they are not counted as planned. Put each into the plan to give it its own line.'
                        : 'These purchases belong to the project but to no line of the cost plan, so they are not counted as planned.'}
                    </p>
                    {loose.map((purchase) => (
                      <div key={purchase.id}>
                        {subRow(purchase)}
                        {canPlan && purchase.status !== 'declined' && (
                          <Button
                            kind="ghost"
                            size="sm"
                            renderIcon={Add}
                            disabled={toPlan.isPending}
                            onClick={() => toPlan.mutate(purchase.id)}
                          >
                            Add “{purchase.item}” to the cost plan
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <div className="wg-cplan__row wg-cplan__row--total">
                  <span>Total</span>
                  <span>{formatMoney(project.totals.planned)}</span>
                  <span>{formatMoney(project.totals.inPurchases)}</span>
                  <span>
                    {over > 0 ? `${formatCents(over)} over plan` : `${formatCents(notRequested)} not requested yet`}
                  </span>
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="wg-pj-side">
          <section className="wg-tile wg-pj-next" aria-label="What happens next">
            <h3>What happens next</h3>
            <ReasonBlock project={project} />
            {draftLike && (
              <>
                <p className="wg-muted">
                  {checklist.complete ? 'Everything is there.' : 'Before it can go to approval:'}
                </p>
                <ul className="wg-todo-list">
                  {rows.map((row) => (
                    <li key={row.key} className={row.done ? 'is-done' : 'is-open'}>
                      {row.done ? (
                        <Checkmark size={16} aria-label="Done" />
                      ) : (
                        <ErrorFilled size={16} aria-label="Open" />
                      )}
                      {!row.done && row.itemId ? (
                        <CarbonLink
                          href="#"
                          onClick={(event) => {
                            event.preventDefault();
                            setSelected({ kind: 'item', id: row.itemId as string });
                          }}
                        >
                          {row.label}
                        </CarbonLink>
                      ) : (
                        <span>{row.label}</span>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="wg-next__actions">
                  {project.canSubmit && (
                    <Button
                      kind="primary"
                      size="md"
                      renderIcon={ArrowRight}
                      disabled={!checklist.complete || submit.isPending}
                      onClick={() => submit.mutate(undefined)}
                    >
                      Hand in for approval
                    </Button>
                  )}
                  {project.canEdit && (
                    <Button kind="ghost" size="md" onClick={() => edit.open(true)}>
                      Edit
                    </Button>
                  )}
                </div>
              </>
            )}
            {project.status === 'submitted' && (
              <>
                <p className="wg-muted">Waiting for management to decide.</p>
                {project.canDecide && (
                  <div className="wg-next__actions">
                    <Button kind="primary" size="md" renderIcon={ArrowRight} onClick={() => approve.open(true)}>
                      Approve
                    </Button>
                    <Button kind="ghost" size="md" onClick={() => reason.open('return')}>
                      Return with a comment
                    </Button>
                    <Button kind="danger--ghost" size="md" onClick={() => reason.open('decline')}>
                      Decline
                    </Button>
                  </div>
                )}
              </>
            )}
            {project.status === 'wiref' && (
              <>
                <p className="wg-muted">
                  {project.wirefRequestPending ? 'Not sent to the WiRef yet.' : 'Waiting for the WiRef.'}
                </p>
                {project.canDecide && (
                  <div className="wg-next__actions">
                    <Button kind="primary" size="md" renderIcon={Checkmark} onClick={() => wiref.open(true)}>
                      WiRef approved it
                    </Button>
                    <Button kind="danger--ghost" size="md" onClick={() => reason.open('wiref-decline')}>
                      WiRef declined it
                    </Button>
                  </div>
                )}
              </>
            )}
            {project.status === 'running' && (
              <div className="wg-next__actions">
                {project.canComplete && (
                  <Button kind="primary" size="md" renderIcon={Checkmark} onClick={() => complete.open(true)}>
                    Complete the project
                  </Button>
                )}
                {finance && project.advanceStatus === 'asked' && (
                  <Button kind="ghost" size="md" disabled={advance.isPending} onClick={() => advance.mutate(undefined)}>
                    Advance arrived
                  </Button>
                )}
              </div>
            )}
            {project.status === 'completed' && <p>{project.completionReport || 'The project is completed.'}</p>}
            {project.status === 'declined' && <p className="wg-muted">This project was declined.</p>}
          </section>
          {finance && (
            <section className="wg-tile" aria-label="Request for the WiRef">
              <div className="wg-pj-cardhead">
                <h3>Request for the WiRef</h3>
                <Tag size="sm" type={project.hasRequestPdf && !project.wirefRequestPending ? 'green' : 'gray'}>
                  {project.hasRequestPdf && !project.wirefRequestPending ? 'Sent' : 'Not sent yet'}
                </Tag>
              </div>
              <p className="wg-muted">Sent to the WiRef by e-mail once approved.</p>
              {attachments.length > 0 && (
                <ul className="wg-plist wg-docs">
                  {attachments.map((entry) => (
                    <li key={entry}>{entry}</li>
                  ))}
                </ul>
              )}
              <div className="wg-next__actions">
                {project.wirefRequestPending && (
                  <Button
                    kind="primary"
                    size="md"
                    renderIcon={ArrowRight}
                    disabled={sendWiRef.isPending}
                    onClick={() => (project.signatureMissing ? sendSigned.open(true) : sendWiRef.mutate(undefined))}
                  >
                    Send to the WiRef
                  </Button>
                )}
                <Button kind="tertiary" size="md" onClick={() => preview.open(true)}>
                  Preview the form
                </Button>
                {project.hasRequestPdf && (
                  <Button kind="ghost" size="md" onClick={() => sentPdf.open(true)}>
                    Show the sent form
                  </Button>
                )}
              </div>
            </section>
          )}

          <section className="wg-tile" aria-label="About">
            <h3>About</h3>
            <dl className="wg-about">
              <div className="wg-about__full">
                <dt>What we want to do</dt>
                <dd>{project.goal || '–'}</dd>
              </div>
              <div className="wg-about__full">
                <dt>What it improves</dt>
                <dd>{project.benefit || '–'}</dd>
              </div>
              <div>
                <dt>Planned income</dt>
                <dd>{formatMoney(project.plannedIncome)}</dd>
              </div>
              <div>
                <dt>People</dt>
                <dd>{project.people}</dd>
              </div>
              <div>
                <dt>Paid from</dt>
                <dd>
                  {finance && !isEndState(project) ? (
                    <Select
                      id="wg-paid-from"
                      labelText="Paid from"
                      hideLabel
                      size="sm"
                      value={project.paidFrom ?? ''}
                      disabled={paidFrom.isPending}
                      onChange={(event) => {
                        if (event.target.value) paidFrom.mutate(event.target.value as WorkingGroupProjectPaidFrom);
                      }}
                    >
                      {!project.paidFrom && <SelectItem value="" text="Not decided yet" />}
                      {Object.entries(PAID_FROM_LABEL).map(([id, label]) => (
                        <SelectItem key={id} value={id} text={label} />
                      ))}
                    </Select>
                  ) : (
                    paidFromLabel(project)
                  )}
                  <small>{paidFromNote}</small>
                </dd>
              </div>
              <div>
                <dt>WiRef number</dt>
                <dd>{project.wirefNumber || '–'}</dd>
              </div>
              <div>
                <dt>Advance from HTU</dt>
                <dd>
                  {project.advanceRequested
                    ? project.advanceAmount
                      ? formatMoney(project.advanceAmount)
                      : 'Whole planned amount'
                    : 'None'}
                  <small>{advanceNote}</small>
                </dd>
              </div>
            </dl>
          </section>

          <LinkedTasks groupId={project.groupId} tasks={project.linkedTasks} />

          <section className="wg-tile" aria-label="History">
            <h3>History</h3>
            <ol className="wg-plist">
              {history.map((entry) => (
                <li key={`${entry.status}-${entry.at}`}>
                  <span>
                    {HISTORY_LABEL[entry.status] ??
                      PROJECT_STATUS_LABEL[entry.status as WorkingGroupProject['status']] ??
                      entry.status}
                    {' · '}
                    {entry.actor?.displayName ?? 'Former member'}
                  </span>
                  <span>{formatDate(entry.at)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      {edit.value && (
        <ProjectDialog
          groups={group ? [group] : []}
          initialGroupId={project.groupId}
          project={project}
          onClose={edit.close}
        />
      )}
      {addItem.value && <ItemDialog project={project} onClose={addItem.close} />}
      {approve.value && <ApproveDialog project={project} onClose={approve.close} />}
      {reason.value && <ReasonDialog project={project} mode={reason.value} onClose={reason.close} />}
      {sendSigned.value && <SendToWiRefDialog project={project} onClose={sendSigned.close} />}
      {wiref.value && <WiRefDecisionDialog project={project} onClose={wiref.close} />}
      {complete.value && <CompleteDialog project={project} onClose={complete.close} />}
      {buy.value && group && (
        <AddPurchasesDialog
          groups={[group]}
          initialGroupId={group.id}
          prefill={buy.value === 'plain' ? undefined : buy.value}
          onClose={buy.close}
        />
      )}
      {preview.value && (
        <FilePreview
          title="Projektantrag"
          cacheKey={`preview-${project.id}-${project.version}`}
          load={() => previewWorkingGroupProjectRequest(project.id, {})}
          downloadUrl={getDownloadWorkingGroupProjectRequestPdfUrl(project.id)}
          onClose={preview.close}
        />
      )}
      {sentPdf.value && (
        <FilePreview
          title="Projektantrag"
          cacheKey={`sent-${project.id}-${project.version}`}
          load={(signal) => downloadWorkingGroupProjectRequestPdf(project.id, { signal })}
          downloadUrl={getDownloadWorkingGroupProjectRequestPdfUrl(project.id)}
          onClose={sentPdf.close}
        />
      )}
    </PageShell>
  );
}

function PurchaseSubRow({
  purchase,
  picked,
  onSelect,
}: {
  purchase: WorkingGroupPurchase;
  picked: boolean;
  onSelect: () => void;
}) {
  const stage = stageOf(purchase);
  return (
    <button
      type="button"
      className={`wg-cplan__row wg-cplan__row--sub${picked ? ' is-selected' : ''}`}
      aria-pressed={picked}
      onClick={onSelect}
    >
      <span>
        <strong>{purchase.item}</strong>
        <small>
          Purchase · {purchase.quantity} × · {purchase.requester ? firstName(purchase.requester) : 'Former member'} ·{' '}
          {purchase.how === 'self' ? 'buys it, gets the money back' : 'collective order'}
        </small>
      </span>
      <span />
      <span>{formatCents(amountCents(purchase))}</span>
      <span
        className={`wg-track${stage.declined ? ' is-declined' : ''}${stage.index === stage.steps.length - 1 && !stage.declined ? ' is-done' : ''}`}
      >
        <span className="wg-track__bar" aria-hidden="true">
          {stage.steps.map((step, index) => (
            <i key={step} className={index < stage.index ? 'is-past' : index === stage.index ? 'is-now' : ''} />
          ))}
        </span>
        <span className="wg-track__l">{stage.label}</span>
      </span>
    </button>
  );
}
