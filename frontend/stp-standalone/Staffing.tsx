/* eslint-disable react-refresh/only-export-components -- PROTOTYPE */
import { useState } from 'react';
import {
  Button, Checkbox, Table, TableBatchAction, TableBatchActions, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow,
  TableSelectAll, TableSelectRow, TableToolbar, TableToolbarContent, TableToolbarSearch, Tab, TabList, TabPanel, TabPanels, Tabs, Tag, Tile,
} from '@carbon/react';
import { Locked, Unlocked, UserFollow, WarningFilled, Unknown } from '@carbon/icons-react';
import { PageShell } from '../src/app/PageShell';
import { EmptyState } from '../src/app/PageState';
import { PanelFrame } from '../src/app/components/PanelFrame';
import { TableFilters } from '../src/app/components/TableFilters';
import { useNotify } from '../src/app/toasts';
import { PersonPanel } from './PersonPanel';
import {
  accessOf, day, DEADLINE, initialRules, ME, missing, people as samplePeople, readyForSupervisor, reason, roleLabel, signedUp, stateOf,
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
function TodoCard({ title, icon: Icon, rows, action, onAction, onOpen }: {
  title: string; icon: typeof Locked; rows: Row[]; action: string; onAction: (person: Person) => void; onOpen: (person: Person) => void;
}) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  return (
    <section className="sx-todo">
      <h2><Icon size={20} /> {title} <span>{rows.length}</span></h2>
      <ul>
        {(all ? rows : rows.slice(0, 3)).map(({ person, why }) => (
          <li key={person.id}>
            <button type="button" className="sx-todo__who" onClick={() => onOpen(person)}>
              <Avatar name={person.name} />
              <span>{person.name}<small>{why}</small></span>
            </button>
            <Button kind="ghost" size="lg" onClick={() => onAction(person)} aria-label={`${action}: ${person.name}`}>{action}</Button>
          </li>
        ))}
      </ul>
      {rows.length > 3 && <Button kind="ghost" size="sm" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${rows.length}`}</Button>}
    </section>
  );
}

type FilterKey = 'role' | 'access' | 'days' | 'training' | 'lab';
type Filters = Partial<Record<FilterKey, string[]>>;
const valueOf: Record<FilterKey, (person: Person) => string[]> = {
  role: (person) => [person.role],
  access: (person) => [stateOf(person)],
  days: (person) => [missing(person) > 0 ? 'missing' : 'reached', ...(person.booked.length ? ['booked'] : [])],
  training: (person) => person.trainings,
  lab: (person) => [person.labRules ? 'yes' : 'no'],
};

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

function PeopleTab({ rules }: { rules: AccessRules }) {
  const notify = useNotify();
  const [list, setList] = useState(samplePeople);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const record = (ids: string[], state: AccessState, note?: string) => {
    const before = list;
    setList(list.map((item) => (ids.includes(item.id) ? { ...item, access: [{ state, on: TODAY, by: ME, note: note?.trim() || undefined }, ...item.access] } : item)));
    setPicked([]);
    const who = ids.length === 1 ? list.find((item) => item.id === ids[0])?.name : `${ids.length} people`;
    notify({ kind: 'success', title: `${who}: ${state === 'yes' ? 'access given' : 'access taken away'}`, action: { label: 'Undo', run: () => setList(before) } });
  };
  const setRole = (person: Person, role: Role) => {
    const before = list;
    setList(list.map((item) => (item.id === person.id ? { ...item, role } : item)));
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
      (Object.keys(filters) as FilterKey[]).every((key) => !filters[key]?.length || filters[key]?.some((value) => valueOf[key](item).includes(value))),
  );
  const toggle = (key: FilterKey, value: string) =>
    setFilters({ ...filters, [key]: filters[key]?.includes(value) ? filters[key]?.filter((item) => item !== value) : [...(filters[key] ?? []), value] });
  const quick = (label: string, key: FilterKey, value: string) => (
    <Button kind="ghost" size="lg" className="sx-quick" aria-pressed={Boolean(filters[key]?.includes(value))} onClick={() => toggle(key, value)}>{label}</Button>
  );
  const open = list.find((item) => item.id === openId) ?? null;
  const chosen = visible.filter((item) => picked.includes(item.id));
  const allTrainings = [...new Set(list.flatMap((item) => item.trainings))].sort();

  return (
    <div className="sx-page">
      {give.length + take.length + ready.length > 0 && (
        <div className="sx-todos">
          <TodoCard title="Give room access" icon={Unlocked} rows={give} action="Mark as given" onAction={(item) => record([item.id], 'yes')} onOpen={(item) => setOpenId(item.id)} />
          <TodoCard title="Take room access away" icon={Locked} rows={take} action="Mark as taken away" onAction={(item) => record([item.id], 'no')} onOpen={(item) => setOpenId(item.id)} />
          <TodoCard title="Ready for supervisor" icon={UserFollow} rows={ready} action="Make supervisor" onAction={(item) => setRole(item, 'supervisor')} onOpen={(item) => setOpenId(item.id)} />
        </div>
      )}
      <div className="sx-split">
        <TableContainer className="sx-table">
          <TableToolbar aria-label="People toolbar">
            <TableBatchActions totalSelected={chosen.length} shouldShowBatchActions={chosen.length > 0} onCancel={() => setPicked([])}
              translateWithId={(id, state) => id === 'carbon.table.batch.cancel' ? 'Cancel' : `${state?.totalSelected ?? 0} selected`}>
              <TableBatchAction tabIndex={chosen.length ? 0 : -1} renderIcon={Unlocked} onClick={() => record(chosen.map((item) => item.id), 'yes')}>Access given</TableBatchAction>
              <TableBatchAction tabIndex={chosen.length ? 0 : -1} renderIcon={Locked} onClick={() => record(chosen.map((item) => item.id), 'no')}>Access taken away</TableBatchAction>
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
                  <TableCell className="sx-wide"><span className="sx-tags">{item.trainings.length ? item.trainings.map((name) => <Tag key={name} size="sm" type="cool-gray">{name}</Tag>) : <em>None</em>}</span></TableCell>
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
