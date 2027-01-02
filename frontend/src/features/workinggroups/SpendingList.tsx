import { useState } from 'react';
import { Button } from '@carbon/react';
import { Add, ChevronDown, ChevronRight, Folder } from '@carbon/icons-react';
import type { WorkingGroupPurchase } from '../../api/generated/models';
import { formatCents, toCents } from '../orders/money';
import { COUNTS_LABEL, amountCents, countsAs } from './financeModel';
import { budgetLabel, projectSteps, who } from './projectModel';
import { NextStepButton, RowLine } from './PurchaseList';
import { HOW_LABEL, purchaseSteps, stageLabel, type Viewer } from './purchaseModel';
import {
  PROJECT_STEP_LABEL,
  STAGES,
  projectStep,
  sortKey,
  stageOf,
  turnsInside,
  type Entry,
  type ProjectStep,
} from './spendingModel';
import { firstName, formatDateOnly } from './taskModel';
import type { PurchaseActions } from './usePurchaseActions';
import { WayTrack } from './Way';

type ProjectEntry = Extract<Entry, { kind: 'project' }>;

interface Props {
  entries: readonly Entry[];
  showGroup: boolean;
  viewer: Viewer;
  actions: PurchaseActions;
  selectedId: string | null;
  /** Projects that show their purchases because a filter or the search found one of them. */
  forcedOpen: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onProjectStep: (entry: ProjectEntry, step: ProjectStep) => void;
  /** Present where the viewer may buy for this project. */
  onBuy: (entry: ProjectEntry) => (() => void) | undefined;
}

const FINISHED_AT_FIRST = 5;
const ROW = 'wg-lrow wg-prow wg-prow--group';

/** Projects first, then the newest. */
const byKindAndDate = (a: Entry, b: Entry) =>
  Number(b.kind === 'project') - Number(a.kind === 'project') || sortKey(b).localeCompare(sortKey(a));

/** Projects with their purchases inside, and purchases that need no project, in one list by stage. */
export function SpendingList(props: Props) {
  const { entries, forcedOpen } = props;
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [allFinished, setAllFinished] = useState(false);
  const sections = STAGES.map((stage) => ({
    ...stage,
    items: entries.filter((entry) => stageOf(entry) === stage.key).sort(byKindAndDate),
  })).filter((section) => section.items.length > 0);

  if (sections.length === 0) return <p className="wg-empty">Nothing matches.</p>;
  return (
    <div className="wg-list wg-spend">
      <div className="wg-line wg-line--head" aria-hidden="true">
        <span />
        <div className={`${ROW} wg-lrow--head`}>
          <span>Amount</span>
          <span>What</span>
          <span>Paid</span>
          <span>Stage</span>
        </div>
        <span className="wg-line__do">Next step</span>
      </div>
      {sections.map((section) => {
        const short = section.key === 'finished' && !allFinished && section.items.length > FINISHED_AT_FIRST + 1;
        const items = short ? section.items.slice(0, FINISHED_AT_FIRST) : section.items;
        return (
          <section key={section.key} aria-labelledby={`wg-sgroup-${section.key}`}>
            <h3 id={`wg-sgroup-${section.key}`} className={`wg-lweek ${section.tone}`}>
              {section.label} <small>{section.items.length}</small>
            </h3>
            <ul className="wg-llist">
              {items.map((entry) =>
                entry.kind === 'project' ? (
                  <ProjectLines
                    key={entry.id}
                    {...props}
                    entry={entry}
                    tone={section.tone}
                    open={opened[entry.id] ?? forcedOpen.has(entry.id)}
                    onToggle={(open) => setOpened((previous) => ({ ...previous, [entry.id]: open }))}
                  />
                ) : (
                  <SingleLine key={entry.id} {...props} entry={entry} tone={section.tone} />
                ),
              )}
            </ul>
            {short && (
              <Button kind="ghost" size="md" onClick={() => setAllFinished(true)}>
                Show all {section.items.length}
              </Button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ProjectLines({
  entry,
  tone,
  open,
  onToggle,
  showGroup,
  viewer,
  actions,
  selectedId,
  onSelect,
  onProjectStep,
  onBuy,
}: Props & { entry: ProjectEntry; tone: string; open: boolean; onToggle: (open: boolean) => void }) {
  const { project, purchases } = entry;
  const counted = project.status === 'running' || project.status === 'completed';
  const selected = selectedId === entry.id;
  const step = projectStep(project, viewer);
  const inside = turnsInside(purchases, viewer).length;
  const buy = onBuy(entry);
  const canOpen = purchases.length > 0 || Boolean(buy);
  const count = entry.total === 1 ? '1 purchase' : `${entry.total} purchases`;
  const detail = [
    entry.total > 0 ? `Project with ${count}` : 'Project',
    who(project),
    showGroup && (project.groupName || 'No group'),
  ];
  return (
    <>
      <li className={`wg-line ${tone}${selected ? ' is-selected' : ''}`}>
        {canOpen ? (
          <button
            type="button"
            className="wg-spend__toggle"
            aria-expanded={open}
            aria-label={`${open ? 'Hide' : 'Show'} the purchases of ${project.title}`}
            onClick={() => onToggle(!open)}
          >
            {open ? <ChevronDown /> : <ChevronRight />}
          </button>
        ) : (
          <span className="wg-spend__toggle" />
        )}
        <button
          type="button"
          className={`${ROW}${tone === 'wg-bk-done' ? ' wg-bk-done' : ''}${selected ? ' is-selected' : ''}`}
          aria-pressed={selected}
          onClick={() => onSelect(entry.id)}
        >
          <span className="wg-pamount">
            <strong>{formatCents(toCents(project.totals.planned))}</strong>
            <small>{counted ? `${formatCents(toCents(project.totals.spent))} spent` : 'Not counted yet'}</small>
          </span>
          <span className="wg-lwhat">
            <span className="wg-lwhat__title wg-spend__project">
              <Folder aria-hidden="true" />
              {project.title}
            </span>
            <small>{detail.filter(Boolean).join(' · ')}</small>
          </span>
          <span className="wg-lfrom">{budgetLabel(project)}</span>
          <WayTrack steps={projectSteps(project)} />
        </button>
        <span className="wg-line__do">
          {step ? (
            <Button
              kind="ghost"
              size="sm"
              aria-label={`${PROJECT_STEP_LABEL[step]}: ${project.title}`}
              onClick={() => onProjectStep(entry, step)}
            >
              {PROJECT_STEP_LABEL[step]}
            </Button>
          ) : (
            inside > 0 &&
            !open && (
              <Button
                kind="ghost"
                size="sm"
                aria-label={`Show the ${inside} open steps in ${project.title}`}
                onClick={() => onToggle(true)}
              >
                {inside === 1 ? '1 step inside' : `${inside} steps inside`}
              </Button>
            )
          )}
        </span>
      </li>
      {open &&
        purchases.map((purchase) => (
          <PurchaseLine
            key={purchase.id}
            sub
            tone={tone}
            purchase={purchase}
            detail={[`${purchase.quantity} ×`, purchase.requester ? firstName(purchase.requester) : 'Former member']}
            viewer={viewer}
            actions={actions}
            selected={selectedId === purchase.id}
            onSelect={onSelect}
          />
        ))}
      {open && buy && (
        <li className={`wg-line wg-line--sub wg-spend__buy ${tone}`}>
          <span />
          <span>
            <Button kind="ghost" size="sm" renderIcon={Add} onClick={buy}>
              Buy something for this project
            </Button>
          </span>
        </li>
      )}
    </>
  );
}

function SingleLine({
  entry,
  tone,
  showGroup,
  viewer,
  actions,
  selectedId,
  onSelect,
}: Props & { entry: Exclude<Entry, { kind: 'project' }>; tone: string }) {
  if (entry.kind === 'purchase') {
    const { purchase } = entry;
    return (
      <PurchaseLine
        purchase={purchase}
        tone={tone}
        detail={[
          `${purchase.quantity} ×`,
          purchase.requester ? firstName(purchase.requester) : 'Former member',
          showGroup ? purchase.groupName : '',
        ]}
        viewer={viewer}
        actions={actions}
        selected={selectedId === entry.id}
        onSelect={onSelect}
      />
    );
  }
  const { booking } = entry;
  const selected = selectedId === entry.id;
  return (
    <li className={`wg-line ${tone}${selected ? ' is-selected' : ''}`}>
      <span />
      <button type="button" className={`${ROW} wg-bk-done`} aria-pressed={selected} onClick={() => onSelect(entry.id)}>
        <span className="wg-pamount">
          <strong>{formatCents(toCents(booking.amount))}</strong>
          <small>{COUNTS_LABEL.spent}</small>
        </span>
        <span className="wg-lwhat">
          <span className="wg-lwhat__title">{booking.text}</span>
          <small>
            {[formatDateOnly(booking.bookedOn), showGroup && booking.groupName].filter(Boolean).join(' · ')}
          </small>
        </span>
        <span className="wg-lfrom">Booked directly</span>
        <span className="wg-muted">–</span>
      </button>
      <span className="wg-line__do" />
    </li>
  );
}

function PurchaseLine({
  purchase,
  sub = false,
  tone = '',
  detail,
  viewer,
  actions,
  selected,
  onSelect,
}: {
  purchase: WorkingGroupPurchase;
  sub?: boolean;
  tone?: string;
  detail: string[];
  viewer: Viewer;
  actions: PurchaseActions;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <RowLine
      sub={sub}
      tone={tone}
      selected={selected}
      next={<NextStepButton purchase={purchase} viewer={viewer} actions={actions} />}
    >
      <span />
      <button
        type="button"
        className={`${ROW}${sub ? ' wg-subrow' : tone === 'wg-bk-done' ? ' wg-bk-done' : ''}${selected ? ' is-selected' : ''}`}
        aria-pressed={selected}
        onClick={() => onSelect(purchase.id)}
      >
        <span className="wg-pamount">
          <strong>{formatCents(amountCents(purchase))}</strong>
          <small>{COUNTS_LABEL[countsAs(purchase)]}</small>
        </span>
        <span className={sub ? 'wg-lwhat wg-tree' : 'wg-lwhat'}>
          <span className="wg-lwhat__title">{purchase.item}</span>
          <small>{detail.filter(Boolean).join(' · ')}</small>
        </span>
        <span className="wg-lfrom">{HOW_LABEL[purchase.how]}</span>
        <WayTrack steps={purchaseSteps(purchase)} label={stageLabel(purchase)} />
      </button>
    </RowLine>
  );
}
