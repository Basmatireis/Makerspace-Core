/* eslint-disable react-refresh/only-export-components -- PROTOTYPE */
import { useRef, useState } from 'react';
import {
  Button, Checkbox, Modal, Table, TableBatchAction, TableBatchActions, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow,
  TableSelectAll, TableSelectRow, TableToolbar, TableToolbarContent, TableToolbarSearch, Tab, TabList, TabPanel, TabPanels, Tabs, Tag, Tile,
} from '@carbon/react';
import { ArrowDown, Close, Locked, Unlocked, UserFollow, WarningFilled, Unknown } from '@carbon/icons-react';
import { PageShell } from '../src/app/PageShell';
import { EmptyState } from '../src/app/PageState';
import { PanelFrame } from '../src/app/components/PanelFrame';
import { TableFilters } from '../src/app/components/TableFilters';
import { useNotify } from '../src/app/toasts';
import { PersonPanel } from './PersonPanel';
import {
  accessOf, day, DEADLINE, initialRules, ME, missing, people as samplePeople, READY_AFTER, readyForSupervisor, reason, roleLabel, signedUp, stateOf,
  TODAY, todoOf, weekday, type AccessRules, type AccessState, type Person, type Role,
} from './model';

export const Avatar = ({ name, large }: { name: string; large?: boolean }) => (
  <span className={`sx-avatar${large ? ' sx-avatar--lg' : ''}`} aria-hidden="true">{name.split(' ').map((part) => part[0]).join('')}</span>
);

export function AccessLabel({ person }: { person: Person }) {
  const entry = accessOf(person);
  const state = stateOf(person);
  const Icon = state === 'yes' ? Unlocked : state === 'no' ? Locked : Unknown;
  return (
    <span className={`sx-access sx-access--${state}`}>
      <Icon />
      <span>
        {state === 'yes' ? 'Has access' : state === 'no' ? 'No access' : 'Not recorded'}
        {entry && <small>since {day(entry.on, !entry.on.startsWith('2026'))}</small>}
      </span>
    </span>
  );
}

type Row = { person: Person; why: string };
function TodoCard({ title, icon: Icon, rows, action, shown, onAction, onOpen, onShowAll }: {
  title: string; icon: typeof Locked; rows: Row[]; action: string; onAction: (person: Person) => void; onOpen: (person: Person) => void;
  /** Whether the table below is filtered to these people. */
  shown: boolean; onShowAll: () => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="sx-todo">
      <h2><Icon size={20} /> {title} <span>{rows.length}</span></h2>
      <ul>
        {rows.slice(0, 3).map(({ person, why }) => (
          <li key={person.id}>
            <button type="button" className="sx-todo__who" onClick={() => onOpen(person)}>
              <Avatar name={person.name} />
              <span>{person.name}<small>{why}</small></span>
            </button>
            <Button kind="ghost" size="lg" onClick={() => onAction(person)} aria-label={`${action}: ${person.name}`}>{action}</Button>
          </li>
        ))}
      </ul>
      {rows.length > 3 && <Button kind="ghost" size="md" className="sx-todo__all" aria-pressed={shown} renderIcon={shown ? Close : ArrowDown} onClick={onShowAll}>{shown ? 'Show everyone again' : `Show all ${rows.length} in the table`}</Button>}
    </section>
  );
}

type TodoKind = 'give' | 'take' | 'ready';
const inTodo = (person: Person, kind: string, rules: AccessRules) => (kind === 'ready' ? readyForSupervisor(person) : todoOf(person, rules) === kind);

type FilterKey = 'todo' | 'role' | 'access' | 'days' | 'training' | 'lab';
type Filters = Partial<Record<FilterKey, string[]>>;
const valueOf: Record<FilterKey, (person: Person, rules: AccessRules) => string[]> = {
  todo: (person, rules) => ['give', 'take', 'ready'].filter((kind) => inTodo(person, kind, rules)),
  role: (person) => [person.role],
  access: (person) => [stateOf(person)],
  days: (person) => [missing(person) > 0 ? 'missing' : 'reached', ...(person.booked.length ? ['booked'] : [])],
  training: (person) => person.trainings,
  lab: (person) => [person.labRules ? 'yes' : 'no'],
};

/** One line however many trainings there are; the panel lists them all. */
function Trainings({ names }: { names: string[] }) {
  if (names.length === 0) return <em>None</em>;
  const rest = names.slice(1);
  return (
    <span className="sx-tags">
      <Tag size="sm" type="cool-gray">{names[0]}</Tag>
      {rest.length > 0 && <span title={rest.join(', ')} aria-label={`and ${rest.join(', ')}`} role="note">+{rest.length}</span>}
    </span>
  );
}

function Pips({ person }: { person: Person }) {
  const total = Math.max(person.minimum, signedUp(person));
  return (
    <span className="sx-pips" aria-hidden="true">
      {Array.from({ length: total }, (_, index) => (
        <i key={index} className={index < person.staffed.length ? 'is-staffed' : index < signedUp(person) ? 'is-booked' : ''} />
      ))}
    </span>
  );
}

export const daysText = (person: Person) =>
  person.role === 'visitor' ? '–' : person.excused ? 'Excused' : person.minimum === 0 ? `${signedUp(person)}, no minimum` : `${signedUp(person)} of ${person.minimum}`;

/** Only trainees can be promoted. Those who are ready are ticked; anyone else needs a deliberate tick. */
function PromoteDialog({ people, onClose, onPromote }: { people: Person[]; onClose: () => void; onPromote: (ids: string[]) => void }) {
  const trainees = people.filter((item) => item.role === 'trainee').sort((a, b) => Number(readyForSupervisor(b)) - Number(readyForSupervisor(a)));
  const others = people.length - trainees.length;
  const [ticked, setTicked] = useState(() => trainees.filter(readyForSupervisor).map((item) => item.id));
  return (
    <Modal open size="sm" modalHeading="Make trainees supervisors" primaryButtonText={ticked.length === 1 ? 'Make 1 supervisor' : `Make ${ticked.length} supervisors`} primaryButtonDisabled={ticked.length === 0}
      secondaryButtonText="Cancel" onRequestClose={onClose} onRequestSubmit={() => onPromote(ticked)}>
      <div className="sx-promote">
        <p>They take supervisor places from now on. Open days already staffed still count.</p>
        <fieldset>
          <legend className="cds--visually-hidden">Trainees</legend>
          {trainees.map((item) => (
            <Checkbox key={item.id} id={`promote-${item.id}`} labelText={item.name} checked={ticked.includes(item.id)}
              helperText={`${readyForSupervisor(item) ? 'Ready' : 'Not ready yet'}, ${item.asTrainee} of ${READY_AFTER} open days as trainee`}
              onChange={(_event, { checked }) => setTicked(checked ? [...ticked, item.id] : ticked.filter((id) => id !== item.id))} />
          ))}
        </fieldset>
        {others > 0 && <p className="sx-quiet">{others === 1 ? '1 selected person is not a trainee and stays as they are.' : `${others} selected people are not trainees and stay as they are.`}</p>}
      </div>
    </Modal>
  );
}

function PeopleTab({ rules }: { rules: AccessRules }) {
  const notify = useNotify();
  const [list, setList] = useState(samplePeople);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  /** The people chosen when the promotion dialog was opened. */
  const [promoting, setPromoting] = useState<Person[] | null>(null);

  const table = useRef<HTMLDivElement>(null);
  /** Saves the list and drops a to-do filter that has nobody left, so the table does not end up empty. */
  const update = (after: Person[]) => {
    setList(after);
    setFilters((now) => ({ ...now, todo: now.todo?.filter((kind) => after.some((item) => inTodo(item, kind, rules))) }));
  };
  const showAll = (kind: TodoKind) => {
    const shown = filters.todo?.includes(kind);
    setSearch('');
    setPicked([]);
    setFilters(shown ? {} : { todo: [kind] });
    if (!shown) table.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const card = (kind: TodoKind) => ({ shown: Boolean(filters.todo?.includes(kind)), onShowAll: () => showAll(kind), onOpen: (item: Person) => setOpenId(item.id) });

  const record = (ids: string[], state: AccessState, note?: string) => {
    const before = list;
    update(list.map((item) => (ids.includes(item.id) ? { ...item, access: [{ state, on: TODAY, by: ME, note: note?.trim() || undefined }, ...item.access] } : item)));
    setPicked([]);
    const who = ids.length === 1 ? list.find((item) => item.id === ids[0])?.name : `${ids.length} people`;
    notify({ kind: 'success', title: `${who}: ${state === 'yes' ? 'access given' : 'access taken away'}`, action: { label: 'Undo', run: () => setList(before) } });
  };
  const promote = (ids: string[]) => {
    const before = list;
    update(list.map((item) => (ids.includes(item.id) ? { ...item, role: 'supervisor' as const } : item)));
    setPicked([]);
    setPromoting(null);
    const who = ids.length === 1 ? `${list.find((item) => item.id === ids[0])?.name} is now supervisor` : `${ids.length} trainees are now supervisors`;
    notify({ kind: 'success', title: who, action: { label: 'Undo', run: () => setList(before) } });
  };
  const setRole = (person: Person, role: Role) => {
    const before = list;
    update(list.map((item) => (item.id === person.id ? { ...item, role } : item)));
    notify({ kind: 'success', title: `${person.name} is now ${roleLabel(role).toLowerCase()}`, action: { label: 'Undo', run: () => setList(before) } });
  };

  const byName = [...list].sort((a, b) => a.name.localeCompare(b.name));
  const rowsFor = (kind: 'give' | 'take') => byName.filter((item) => todoOf(item, rules) === kind).map((person) => ({ person, why: reason(person, rules) }));
  const give = rowsFor('give');
  const take = rowsFor('take');
  const ready = byName.filter(readyForSupervisor).map((person) => ({ person, why: `${person.asTrainee} open days as trainee` }));
  const unknown = list.filter((item) => stateOf(item) === 'unknown').length;

  const query = search.trim().toLowerCase();
  // People whose recorded access does not match what they earned come first.
  const byNeed = [...byName].sort((a, b) => Number(todoOf(b, rules) !== null) - Number(todoOf(a, rules) !== null));
  const visible = byNeed.filter(
    (item) =>
      // People who left the team only stay on the list while they still have access.
      (item.role !== 'visitor' || stateOf(item) === 'yes') &&
      (!query || [item.name, roleLabel(item.role), ...item.extra, ...item.groups, ...item.trainings].join(' ').toLowerCase().includes(query)) &&
      (Object.keys(filters) as FilterKey[]).every((key) => !filters[key]?.length || filters[key]?.some((value) => valueOf[key](item, rules).includes(value))),
  );
  const toggle = (key: FilterKey, value: string) =>
    setFilters({ ...filters, [key]: filters[key]?.includes(value) ? filters[key]?.filter((item) => item !== value) : [...(filters[key] ?? []), value] });
  const quick = (label: string, key: FilterKey, value: string) => (
    <Button kind="ghost" size="lg" className="sx-quick" aria-pressed={Boolean(filters[key]?.includes(value))} onClick={() => toggle(key, value)}>{label}</Button>
  );
  const open = list.find((item) => item.id === openId) ?? null;
  const chosen = visible.filter((item) => picked.includes(item.id));
  const chosenTrainees = chosen.filter((item) => item.role === 'trainee').length;
  const allTrainings = [...new Set(list.flatMap((item) => item.trainings))].sort();

  return (
    <div className="sx-page">
      {give.length + take.length + ready.length > 0 && (
        <div className="sx-todos">
          <TodoCard title="Give room access" icon={Unlocked} rows={give} {...card('give')} action="Mark as given" onAction={(item) => record([item.id], 'yes')} />
          <TodoCard title="Take room access away" icon={Locked} rows={take} {...card('take')} action="Mark as taken away" onAction={(item) => record([item.id], 'no')} />
          <TodoCard title="Ready for supervisor" icon={UserFollow} rows={ready} {...card('ready')} action="Make supervisor" onAction={(item) => setRole(item, 'supervisor')} />
        </div>
      )}
      <div className="sx-split" ref={table}>
        <TableContainer className="sx-table">
          <TableToolbar aria-label="People toolbar">
            <TableBatchActions totalSelected={chosen.length} shouldShowBatchActions={chosen.length > 0} onCancel={() => setPicked([])}
              translateWithId={(id, state) => id === 'carbon.table.batch.cancel' ? 'Cancel' : `${state?.totalSelected ?? 0} selected`}>
              <TableBatchAction tabIndex={chosen.length ? 0 : -1} renderIcon={Unlocked} onClick={() => record(chosen.map((item) => item.id), 'yes')}>Access given</TableBatchAction>
              <TableBatchAction tabIndex={chosen.length ? 0 : -1} renderIcon={Locked} onClick={() => record(chosen.map((item) => item.id), 'no')}>Access taken away</TableBatchAction>
              {chosenTrainees > 0 && <TableBatchAction renderIcon={UserFollow} onClick={() => setPromoting(chosen)}>{`Make supervisor (${chosenTrainees})`}</TableBatchAction>}
            </TableBatchActions>
            <TableToolbarContent aria-hidden={chosen.length > 0}>
              <TableToolbarSearch persistent id="sx-search" labelText="Search people" placeholder="Name, group or training" value={search} onChange={(_event, value) => setSearch(value ?? '')} onClear={() => setSearch('')} />
              {quick('Below minimum', 'days', 'missing')}
              {quick('Trainees', 'role', 'trainee')}
              {unknown > 0 && quick(`Access not recorded (${unknown})`, 'access', 'unknown')}
              <TableFilters<FilterKey>
                values={filters}
                onChange={setFilters}
                defs={[
                  { key: 'todo', label: 'To do', options: [{ id: 'give', label: 'Give room access' }, { id: 'take', label: 'Take room access away' }, { id: 'ready', label: 'Ready for supervisor' }] },
                  { key: 'access', label: 'Room access', options: [{ id: 'yes', label: 'Has access' }, { id: 'no', label: 'No access' }, { id: 'unknown', label: 'Not recorded' }] },
                  { key: 'role', label: 'Role', options: [{ id: 'supervisor', label: 'Supervisor' }, { id: 'trainee', label: 'Trainee' }] },
                  { key: 'days', label: 'Open days', options: [{ id: 'missing', label: 'Below minimum' }, { id: 'reached', label: 'Minimum reached' }, { id: 'booked', label: 'Signed up for one' }] },
                  { key: 'training', label: 'Training', options: allTrainings.map((id) => ({ id, label: id })) },
                  { key: 'lab', label: 'Lab rules', options: [{ id: 'yes', label: 'Confirmed' }, { id: 'no', label: 'Not confirmed' }] },
                ]}
              />
            </TableToolbarContent>
          </TableToolbar>
          <Table aria-label="Team this semester" size="xl">
            <TableHead>
              <TableRow>
                <TableSelectAll id="sx-all" name="sx-all" aria-label="Select all" checked={visible.length > 0 && chosen.length === visible.length} indeterminate={chosen.length > 0 && chosen.length < visible.length}
                  onSelect={() => setPicked(chosen.length === visible.length ? [] : visible.map((item) => item.id))} />
                <TableHeader>Person</TableHeader>
                <TableHeader>Room access</TableHeader>
                <TableHeader>Open days</TableHeader>
                <TableHeader className="sx-wide">Last and next</TableHeader>
                <TableHeader className="sx-wide">Trainings</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {visible.map((item) => (
                <TableRow key={item.id} isSelected={item.id === openId || picked.includes(item.id)} onClick={() => setOpenId(item.id)}>
                  <TableSelectRow id={`sx-${item.id}`} name={`sx-${item.id}`} aria-label={`Select ${item.name}`} checked={picked.includes(item.id)}
                    onSelect={(event) => { event.stopPropagation(); setPicked(picked.includes(item.id) ? picked.filter((id) => id !== item.id) : [...picked, item.id]); }} />
                  <TableCell>
                    <button type="button" className="sx-person">
                      <Avatar name={item.name} />
                      <span>{item.name}<small>{[roleLabel(item.role), ...item.extra, ...item.groups].join(' · ')}</small>
                        {!item.labRules && <small className="sx-warn"><WarningFilled /> Lab rules not confirmed</small>}</span>
                    </button>
                  </TableCell>
                  <TableCell>
                    <AccessLabel person={item} />
                    {todoOf(item, rules) && <small className="sx-hint">{todoOf(item, rules) === 'give' ? 'Has earned it' : 'No longer earned'}</small>}
                  </TableCell>
                  <TableCell><span className="sx-days"><span>{daysText(item)}</span>{item.role !== 'visitor' && !item.excused && <Pips person={item} />}</span></TableCell>
                  <TableCell className="sx-wide">
                    <span className="sx-when">
                      <span>{item.booked[0] ? `Next ${weekday(item.booked[0])}` : <em>Nothing coming up</em>}</span>
                      <small>{item.lastStaffed ? `Last ${weekday(item.lastStaffed)}` : 'Never staffed'}</small>
                    </span>
                  </TableCell>
                  <TableCell className="sx-wide"><Trainings names={item.trainings} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {visible.length === 0 && <EmptyState title="No people found" description="Try different search terms or filters." />}
          <p className="sx-legend"><span className="sx-pips"><i className="is-staffed" /></span> staffed <span className="sx-pips"><i className="is-booked" /></span> signed up <span className="sx-pips"><i /></span> missing. Sign-up deadline was {day(DEADLINE)}.</p>
        </TableContainer>
        <PanelFrame label="Person details" open={open !== null} placeholder="Pick a person to see their access and open days." onClose={() => setOpenId(null)}>
          {open && <PersonPanel key={open.id} person={open} rules={rules} onRecord={(state, note) => record([open.id], state, note)} onRole={(role) => setRole(open, role)} onClose={() => setOpenId(null)} />}
        </PanelFrame>
      </div>
      {promoting && <PromoteDialog people={promoting} onClose={() => setPromoting(null)} onPromote={promote} />}
    </div>
  );
}

function RulesTab({ rules, onChange }: { rules: AccessRules; onChange: (rules: AccessRules) => void }) {
  const box = (key: keyof AccessRules, label: string, helper?: string) => (
    <Checkbox id={`rule-${key}`} labelText={label} helperText={helper} checked={rules[key]} onChange={(_event, { checked }) => onChange({ ...rules, [key]: checked })} />
  );
  return (
    <div className="sx-page">
      <Tile className="sx-rules">
        <h2>Room access</h2>
        <p>Who has earned access. The app only compares this with what you record, it does not open or lock any door.</p>
        <fieldset><legend>A person needs all of these</legend>
          {box('minimum', 'Open days of the semester reached', 'Signing up is enough. Excused people count as reached. Nobody loses access for this before the sign-up deadline.')}
          {box('labRules', 'Current lab rules confirmed')}
          {box('photo', 'Profile photo uploaded')}
        </fieldset>
        <fieldset><legend>Who can get it</legend>
          <Checkbox id="rule-supervisor" labelText="Supervisors" checked readOnly />
          {box('trainees', 'Trainees')}
        </fieldset>
      </Tile>
      <p className="sx-quiet">The existing rules (minimums, exceptions, deadline) stay below this card and are left out here.</p>
    </div>
  );
}

const TABS = ['People', 'Rules'];
export function StaffingPage() {
  const [tab, setTab] = useState(0);
  const [rules, setRules] = useState(initialRules);
  return (
    <PageShell title="Staffing" breadcrumbs={[{ label: 'Directory' }, { label: 'Staffing' }]} width="wide"
      tabs={
        <Tabs selectedIndex={tab} onChange={({ selectedIndex }) => setTab(selectedIndex)}>
          <TabList aria-label="Staffing sections">{TABS.map((item) => <Tab key={item}>{item}</Tab>)}</TabList>
          <TabPanels>{TABS.map((item) => <TabPanel key={item} className="sx-tab-panel" />)}</TabPanels>
        </Tabs>
      }>
      <div hidden={tab !== 0}><PeopleTab rules={rules} /></div>
      {tab === 1 && <RulesTab rules={rules} onChange={setRules} />}
    </PageShell>
  );
}
