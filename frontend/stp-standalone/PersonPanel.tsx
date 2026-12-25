import { useState } from 'react';
import { Button, IconButton, OverflowMenu, OverflowMenuItem, Tag, TextInput } from '@carbon/react';
import { CheckmarkFilled, Close, ErrorFilled, Locked, Unlocked } from '@carbon/icons-react';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../src/app/components/DetailPanel';
import { Fact, FactsGrid } from '../src/app/components/Facts';
import { useNotify } from '../src/app/toasts';
import { AccessLabel } from './Staffing';
import { conditions, day, earned, roleLabel, stateOf, todoOf, weekday, type AccessRules, type AccessState, type Person, type Role } from './model';

export function PersonPanel({ person, rules, onRecord, onRole, onClose }: {
  person: Person; rules: AccessRules; onRecord: (state: AccessState, note?: string) => void; onRole: (role: Role) => void; onClose: () => void;
}) {
  const notify = useNotify();
  const [note, setNote] = useState('');
  const state = stateOf(person);
  const todo = todoOf(person, rules);
  const save = (next: AccessState) => { onRecord(next, note); setNote(''); };
  const elsewhere = (title: string) => notify({ kind: 'info', title: `${title} works as today` });
  const roles = (['supervisor', 'trainee', 'visitor'] as const).filter((role) => role !== person.role);
  return (
    <DetailPanel>
      <DetailPanelHead
        title={person.name}
        meta={[roleLabel(person.role), ...person.extra].join(' · ')}
        secondary={person.email}
        actions={
          <>
            <OverflowMenu iconDescription={`Actions for ${person.name}`} aria-label={`Actions for ${person.name}`} size="sm" flipped>
              <OverflowMenuItem itemText="Open profile" onClick={() => elsewhere('The profile')} />
              {roles.map((role) => <OverflowMenuItem key={role} itemText={`Make ${role}`} isDelete={role === 'visitor'} onClick={() => onRole(role)} />)}
              <OverflowMenuItem itemText="Excuse for this semester" onClick={() => elsewhere('Excusing')} />
            </OverflowMenu>
            <IconButton label="Close details" kind="ghost" size="sm" align="left" onClick={onClose}><Close /></IconButton>
          </>
        }
      />
      <section className="sx-key">
        <div className="sx-key__state">
          <AccessLabel person={person} />
          <strong>{state === 'unknown' ? 'Does this person have access right now?' : todo === 'give' ? 'Earned, can be given' : todo === 'take' ? 'No longer earned' : earned(person, rules) ? 'Earned' : state === 'no' ? 'Not earned yet' : 'Keeps it until the deadline'}</strong>
        </div>
        <ul className="sx-conditions" aria-label="Conditions for room access">
          {conditions(person, rules).map((item) => (
            <li key={item.id} className={item.met ? 'is-met' : ''}>
              {item.met ? <CheckmarkFilled aria-label="Met" /> : <ErrorFilled aria-label="Not met" />}<span>{item.label}</span><span>{item.detail}</span>
            </li>
          ))}
        </ul>
        <TextInput id="sx-note" size="md" labelText="Note (optional)" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
        <div className="sx-key__buttons">
          {state !== 'yes' && <Button size="md" kind={todo === 'give' || state === 'unknown' ? 'primary' : 'tertiary'} renderIcon={Unlocked} onClick={() => save('yes')}>{state === 'unknown' ? 'Has access' : 'Mark as given'}</Button>}
          {state !== 'no' && <Button size="md" kind={todo === 'take' ? 'primary' : 'tertiary'} renderIcon={Locked} onClick={() => save('no')}>{state === 'unknown' ? 'No access' : 'Mark as taken away'}</Button>}
        </div>
      </section>
      {person.access.length > 0 && (
        <DetailPanelSection title="Access history">
          <ul className="sx-lines">
            {person.access.map((entry, index) => (
              <li key={index}><span>{entry.state === 'yes' ? 'Given' : person.access[index + 1]?.state === 'yes' ? 'Taken away' : 'No access'}<small>{[entry.by, entry.note].filter(Boolean).join(': ')}</small></span><span>{day(entry.on, true)}</span></li>
            ))}
          </ul>
        </DetailPanelSection>
      )}
      <DetailPanelSection title="Open days this semester" action={person.role === 'visitor' ? undefined : <Button kind="ghost" size="sm" onClick={() => elsewhere('Assigning')}>Assign</Button>}>
        <ul className="sx-lines">
          {[...person.booked].reverse().map((date) => <li key={date}><span>{weekday(date)}</span><span>Signed up</span></li>)}
          {[...person.staffed].reverse().map((date) => <li key={date}><span>{weekday(date)}</span><span>Staffed</span></li>)}
          {person.booked.length + person.staffed.length === 0 && <li><span>None{person.excused ? `. Excused: ${person.excused}` : ''}</span></li>}
        </ul>
      </DetailPanelSection>
      {person.past.length > 0 && (
        <DetailPanelSection title="Earlier semesters">
          <ul className="sx-lines">{person.past.map((item) => <li key={item.semester}><span>{item.semester}</span><span className={item.count < item.minimum ? 'sx-low' : ''}>{item.count} of {item.minimum}</span></li>)}</ul>
        </DetailPanelSection>
      )}
      <DetailPanelSection title={`Trainings (${person.trainings.length})`}>
        {person.trainings.length > 0 ? <span className="sx-tags">{person.trainings.map((name) => <Tag key={name} size="sm" type="cool-gray">{name}</Tag>)}</span> : <span className="sx-quiet">None</span>}
      </DetailPanelSection>
      <FactsGrid columns={2}>
        <Fact label="Working groups">{person.groups.join(', ') || 'None'}</Fact>
        <Fact label="With us since">{day(person.since, true)}</Fact>
        <Fact label="Last open day">{person.lastStaffed ? day(person.lastStaffed, true) : 'Never'}</Fact>
      </FactsGrid>
    </DetailPanel>
  );
}
