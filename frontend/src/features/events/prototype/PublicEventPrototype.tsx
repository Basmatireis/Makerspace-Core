import '../styles.scss';
import '../public.scss';
import './prototype.scss';
import { Calendar, Location } from '@carbon/icons-react';
import { Button, InlineNotification, Modal, Tag, TextInput, Tile } from '@carbon/react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { dateOf, longDate, timeRange } from '../../opendays/model/dates';
import { ended, free, rangeOf, type Position, type Shift } from './model';
import { shiftTime } from './parts';
import { PrototypeProvider, usePrototype } from './store';

export function PublicEventPrototype() {
  return (
    <PrototypeProvider>
      <PublicEvent />
    </PrototypeProvider>
  );
}

type Signup = { shift: Shift; position: Position; name: string };

/**
 * PROTOTYPE `/events-prototype/public/:id`: the page visitors see, without the app shell. The places marked for
 * public signup use the same list rows as the internal page, with one Sign up button per position and a two-field
 * form.
 */
function PublicEvent() {
  const { eventId = '' } = useParams();
  const { find, assign } = usePrototype();
  const event = find(eventId);
  const [signing, setSigning] = useState<{ shift: Shift; position: Position } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [done, setDone] = useState<Signup[]>([]);
  if (!event || !event.publicLive)
    return (
      <main className="evp-public">
        <h1>This page is not available.</h1>
      </main>
    );
  const range = rangeOf(event);
  const places = event.shifts.flatMap((shift) =>
    shift.positions.filter((position) => position.publicSignup).map((position) => ({ shift, position })),
  );
  const days = [...new Set(event.sessions.map((session) => dateOf(session.startsAt)))];

  return (
    <main className="evp-public">
      <div className="evp-public__hero" style={{ background: `linear-gradient(120deg, ${event.accent}, #161616)` }}>
        <div className="evp-public__inner">
          <Tag type="high-contrast" size="sm">
            Prototype · sample data
          </Tag>
          <h1>{event.publicTitle}</h1>
          <p className="evp-public__facts">
            <span>
              <Calendar aria-hidden="true" />
              {range
                ? `${longDate(dateOf(range.startsAt))}, ${timeRange(range.startsAt, range.endsAt)}`
                : 'To be announced'}
            </span>
            <span>
              <Location aria-hidden="true" />
              {event.location}
            </span>
          </p>
        </div>
      </div>
      <div className="evp-public__inner evp-public__body">
        <p className="evp-public__lead">{event.publicDescription}</p>

        {done.length > 0 && (
          <InlineNotification
            kind="success"
            lowContrast
            hideCloseButton
            title="Thanks, you're signed up"
            subtitle={done
              .map((item) => `${item.shift.name} · ${item.position.name}, ${shiftTime(item.shift)}`)
              .join('; ')}
          />
        )}

        {event.sessions.length > 0 && (
          <section aria-labelledby="evp-programme">
            <h2 id="evp-programme">Programme</h2>
            {days.map((day) => (
              <div key={day} className="evp-timeline">
                {days.length > 1 && <h3>{longDate(day)}</h3>}
                {event.sessions
                  .filter((session) => dateOf(session.startsAt) === day)
                  .map((session) => (
                    <div key={session.id} className="evp-timeline__item">
                      <span className="evp-timeline__time">{timeRange(session.startsAt, session.endsAt)}</span>
                      <div>
                        <strong>{session.name}</strong>
                        {session.location && <div className="ev-secondary">{session.location}</div>}
                        {session.description && <div>{session.description}</div>}
                      </div>
                    </div>
                  ))}
              </div>
            ))}
          </section>
        )}

        {places.length > 0 && (
          <section aria-labelledby="evp-help">
            <h2 id="evp-help">Help us</h2>
            <p className="ev-secondary">No account needed. Pick a place, leave your name and e-mail, done.</p>
            <div className="evp-public__places">
              {places.map(({ shift, position }) => {
                const left = free(position);
                const closed = ended(shift);
                return (
                  <Tile key={position.id} className="evp-public__place">
                    <div>
                      <strong>{position.name}</strong>
                      <div className="ev-secondary">
                        {shift.name} · {longDate(dateOf(shift.startsAt))}, {shiftTime(shift)}
                      </div>
                    </div>
                    <Tag size="sm" type={left ? 'red' : 'gray'}>
                      {left ? `${left} of ${position.required} free` : 'Full'}
                    </Tag>
                    <Button
                      size="sm"
                      disabled={!left || closed}
                      onClick={() => {
                        setSigning({ shift, position });
                        setName('');
                        setEmail('');
                      }}
                    >
                      Sign up
                    </Button>
                  </Tile>
                );
              })}
            </div>
          </section>
        )}
      </div>
      <Modal
        open={Boolean(signing)}
        size="sm"
        modalHeading={signing ? `${signing.position.name} · ${signing.shift.name}` : ''}
        modalLabel={signing ? `${longDate(dateOf(signing.shift.startsAt))}, ${shiftTime(signing.shift)}` : ''}
        primaryButtonText="Sign up"
        secondaryButtonText="Cancel"
        primaryButtonDisabled={!name.trim() || !email.includes('@')}
        onRequestClose={() => setSigning(null)}
        onRequestSubmit={() => {
          if (!signing) return;
          assign(signing.position.id, { id: `ext-${Date.now()}`, name: name.trim(), external: true });
          setDone((current) => [...current, { ...signing, name }]);
          setSigning(null);
        }}
      >
        <div className="evp-form">
          <TextInput id="evp-name" labelText="Name" value={name} onChange={(change) => setName(change.target.value)} />
          <TextInput
            id="evp-email"
            type="email"
            labelText="E-mail"
            helperText="Only for this event: we send a confirmation with a link to cancel."
            value={email}
            onChange={(change) => setEmail(change.target.value)}
          />
        </div>
      </Modal>
    </main>
  );
}
