import '../styles.scss';
import '../public.scss';
import './prototype.scss';
import { Calendar, Location, Locked } from '@carbon/icons-react';
import { Button, InlineNotification, Link as CarbonLink, Modal, Tag, TextInput, Tile } from '@carbon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { dateOf, longDate, timeRange } from '../../opendays/model/dates';
import {
  ended,
  free,
  listedPublicly,
  placesLeft,
  publicSessions,
  rangeOf,
  type Attendance,
  type AttendTarget,
  type Policy,
  type Position,
  type Shift,
} from './model';
import { shiftTime } from './parts';
import { PrototypeProvider, usePrototype } from './store';

export function PublicEventPrototype() {
  return (
    <PrototypeProvider>
      <PublicEventView />
    </PrototypeProvider>
  );
}

/** What a visitor signs up for: the event itself (attendee) or a place in a shift (helper). */
type Target = { kind: 'attend'; at: AttendTarget; title: string } | { kind: 'help'; shift: Shift; position: Position };

/**
 * PROTOTYPE `/events-prototype/public/:id`: the page visitors see, without the app shell. Registering as attendee and
 * taking a helper place follow the same rule per item: members only (sign in), name + confirmed e-mail (two steps,
 * the second one enters the code from the e-mail), or anonymous (one click, only counted).
 */
export function PublicEventView({ eventId: given, preview = false }: { eventId?: string; preview?: boolean }) {
  const { eventId: routeId = '' } = useParams();
  const eventId = given ?? routeId;
  const { find, assign, attend } = usePrototype();
  const event = find(eventId);
  const [target, setTarget] = useState<Target | null>(null);
  const [done, setDone] = useState<string[]>([]);
  // The organizers' preview shows the page before it goes live too.
  if (!event || (!event.publicLive && !preview))
    return (
      <main className="evp-public">
        <div className="evp-public__inner evp-public__body">
          <h1>This page is not available.</h1>
        </div>
      </main>
    );
  const sessions = publicSessions(event);
  // Internal sessions (setup, teardown) do not count for the date visitors see.
  const range = sessions.length ? rangeOf({ ...event, sessions, shifts: [] }) : rangeOf(event);
  const days = [...new Set(sessions.map((session) => dateOf(session.startsAt)))];
  // Member-only places are left out unless the organizer chose to show them.
  const helpShifts = event.shifts
    .filter((shift) => !ended(shift))
    .map((shift) => ({ ...shift, positions: shift.positions.filter((position) => listedPublicly(position.policy)) }))
    .filter((shift) => shift.positions.length > 0);
  // Registrations: the whole event and single shifts (a guided tour) under "Join us"; programme items in the programme.
  const joinItems: { at: AttendTarget; title: string; detail?: string; attendance: Attendance }[] = [
    ...(event.attendance && listedPublicly(event.attendance.policy)
      ? [{ at: { eventId: event.id }, title: event.publicTitle, attendance: event.attendance }]
      : []),
    ...event.shifts
      .filter((shift) => !ended(shift) && shift.attendance && listedPublicly(shift.attendance.policy))
      .map((shift) => ({
        at: { eventId: event.id, shiftId: shift.id },
        title: shift.name,
        detail: `${longDate(dateOf(shift.startsAt))}, ${shiftTime(shift)}`,
        attendance: shift.attendance as Attendance,
      })),
  ];
  const register = (at: AttendTarget, title: string, attendance: Attendance) =>
    attendance.policy.who === 'anonymous'
      ? confirm({ kind: 'attend', at, title }, { name: '', anonymous: true })
      : setTarget({ kind: 'attend', at, title });
  // Inside a programme item the item already names it, so the registration shows no title of its own.
  const registerTile = (at: AttendTarget, title: string, attendance: Attendance, detail?: string, inline = false) => (
    <Tile
      key={at.sessionId ?? at.shiftId ?? at.eventId}
      className={inline ? 'evp-public__place evp-public__place--inline' : 'evp-public__place'}
    >
      <div>
        {!inline && <strong>{title}</strong>}
        {detail && <div className="ev-secondary">{detail}</div>}
        <div className="ev-secondary">{ruleText(attendance.policy)}</div>
      </div>
      <Tag size="sm" type={placesLeft(attendance) === 0 ? 'gray' : 'green'}>
        {attendance.capacity === null
          ? `${attendance.attendees.length} coming`
          : `${placesLeft(attendance)} of ${attendance.capacity} left`}
      </Tag>
      <SignupAction
        policy={attendance.policy}
        full={placesLeft(attendance) === 0}
        eventId={event.id}
        label={attendance.policy.who === 'anonymous' ? "I'm coming" : 'Register'}
        onStart={() => register(at, title, attendance)}
      />
    </Tile>
  );

  const confirm = (item: Target, who: { name: string; email?: string; anonymous: boolean }) => {
    const helper = {
      id: `ext-${Date.now()}`,
      name: who.anonymous ? 'Anonymous' : who.name,
      email: who.email,
      external: true,
      kind: who.anonymous ? ('anonymous' as const) : ('verified' as const),
    };
    if (item.kind === 'attend') attend(item.at, helper);
    else assign(item.position.id, helper);
    const what =
      item.kind === 'attend'
        ? `You're registered for ${item.title}.`
        : `You help as ${item.position.name} (${item.shift.name}, ${shiftTime(item.shift)}).`;
    setDone((current) => [
      ...current,
      who.anonymous
        ? `${what} We stored no details, so there is nothing to cancel online.`
        : `${what} We sent a confirmation with a cancel link to ${who.email}.`,
    ]);
    setTarget(null);
  };

  return (
    <main className="evp-public">
      <div
        className="evp-public__hero"
        style={{
          background: event.publicImage
            ? `linear-gradient(120deg, ${event.accent}cc, #161616e6), center / cover no-repeat url(${event.publicImage})`
            : `linear-gradient(120deg, ${event.accent}, #161616)`,
        }}
      >
        <div className="evp-public__inner">
          <Tag type="high-contrast" size="sm">
            {preview ? 'Preview' : 'Prototype · sample data'}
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

        {done.map((text) => (
          <InlineNotification key={text} kind="success" lowContrast hideCloseButton title="Thanks!" subtitle={text} />
        ))}

        {joinItems.length > 0 && (
          <section aria-labelledby="evp-register">
            <h2 id="evp-register">Join us</h2>
            <div className="evp-public__places">
              {joinItems.map((item) => registerTile(item.at, item.title, item.attendance, item.detail))}
            </div>
          </section>
        )}

        {sessions.length > 0 && (
          <section aria-labelledby="evp-programme">
            <h2 id="evp-programme">Programme</h2>
            {days.map((day) => (
              <div key={day} className="evp-timeline">
                {days.length > 1 && <h3>{longDate(day)}</h3>}
                {sessions
                  .filter((session) => dateOf(session.startsAt) === day)
                  .map((session) => (
                    <div key={session.id} className="evp-timeline__item">
                      <span className="evp-timeline__time">{timeRange(session.startsAt, session.endsAt)}</span>
                      <div>
                        <strong>{session.name}</strong>
                        {session.location && <div className="ev-secondary">{session.location}</div>}
                        {session.description && <div>{session.description}</div>}
                        {session.attendance &&
                          listedPublicly(session.attendance.policy) &&
                          registerTile(
                            { eventId: event.id, sessionId: session.id },
                            session.name,
                            session.attendance,
                            undefined,
                            true,
                          )}
                      </div>
                    </div>
                  ))}
              </div>
            ))}
          </section>
        )}

        {helpShifts.length > 0 && (
          <section aria-labelledby="evp-help">
            <h2 id="evp-help">Help us</h2>
            <p className="ev-secondary">Lend a hand for a few hours.</p>
            <div className="evp-public__places">
              {helpShifts.flatMap((shift) =>
                shift.positions.map((position) => (
                  <Tile key={position.id} className="evp-public__place">
                    <div>
                      <strong>{position.name}</strong>
                      <div className="ev-secondary">
                        {shift.name} · {longDate(dateOf(shift.startsAt))}, {shiftTime(shift)}
                      </div>
                      <div className="ev-secondary">{ruleText(position.policy)}</div>
                    </div>
                    <Tag size="sm" type={free(position) ? 'red' : 'gray'}>
                      {free(position) ? `${free(position)} of ${position.required} free` : 'Full'}
                    </Tag>
                    <SignupAction
                      policy={position.policy}
                      full={free(position) === 0}
                      eventId={event.id}
                      label={position.policy.who === 'anonymous' ? "I'll help" : 'Sign up'}
                      onStart={() =>
                        position.policy.who === 'anonymous'
                          ? confirm({ kind: 'help', shift, position }, { name: '', anonymous: true })
                          : setTarget({ kind: 'help', shift, position })
                      }
                    />
                  </Tile>
                )),
              )}
            </div>
          </section>
        )}
      </div>
      {target && (
        <VerifiedSignup
          target={target}
          onClose={() => setTarget(null)}
          onDone={(name, email) => confirm(target, { name, email, anonymous: false })}
        />
      )}
    </main>
  );
}

function ruleText(policy: Policy): string {
  switch (policy.who) {
    case 'roles':
      return `For members with the role ${policy.roles.join(' or ')}.`;
    case 'members':
      return 'For members. Sign in to sign up.';
    case 'verified':
      return 'Open to everyone. You need your name and e-mail address.';
    default:
      return 'Open to everyone, no details needed.';
  }
}

function SignupAction({
  policy,
  full,
  eventId,
  label,
  onStart,
}: {
  policy: Policy;
  full: boolean;
  eventId: string;
  label: string;
  onStart: () => void;
}) {
  if (full)
    return (
      <Button size="sm" disabled>
        Full
      </Button>
    );
  if (policy.who === 'roles' || policy.who === 'members')
    return (
      <Button size="sm" kind="tertiary" renderIcon={Locked} as={Link} to={`/events/prototype/${eventId}`}>
        Sign in
      </Button>
    );
  return (
    <Button size="sm" onClick={onStart}>
      {label}
    </Button>
  );
}

/** Name and e-mail first, then the code from the e-mail: the address is confirmed before the place is taken. */
function VerifiedSignup({
  target,
  onClose,
  onDone,
}: {
  target: Target;
  onClose: () => void;
  onDone: (name: string, email: string) => void;
}) {
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const heading =
    target.kind === 'attend' ? `Register: ${target.title}` : `${target.position.name} · ${target.shift.name}`;
  const validDetails = name.trim().length > 1 && /.+@.+\..+/.test(email);
  return (
    <Modal
      open
      size="sm"
      modalHeading={heading}
      modalLabel={step === 'details' ? 'Step 1 of 2' : 'Step 2 of 2'}
      primaryButtonText={step === 'details' ? 'Send code' : 'Confirm'}
      secondaryButtonText={step === 'details' ? 'Cancel' : 'Back'}
      primaryButtonDisabled={step === 'details' ? !validDetails : !/^\d{6}$/.test(code)}
      onRequestClose={onClose}
      onSecondarySubmit={() => (step === 'details' ? onClose() : setStep('details'))}
      onRequestSubmit={() => (step === 'details' ? setStep('code') : onDone(name.trim(), email.trim()))}
    >
      {step === 'details' ? (
        <div className="evp-form">
          <TextInput id="evp-name" labelText="Name" value={name} onChange={(change) => setName(change.target.value)} />
          <TextInput
            id="evp-email"
            type="email"
            labelText="E-mail"
            helperText="We send you a code to confirm it. Used only for this event."
            value={email}
            onChange={(change) => setEmail(change.target.value)}
          />
        </div>
      ) : (
        <div className="evp-form">
          <p>
            We sent a 6-digit code to <strong>{email}</strong>.{' '}
            <CarbonLink href="#resend" onClick={(click) => click.preventDefault()}>
              Send again
            </CarbonLink>
          </p>
          <TextInput
            id="evp-code"
            labelText="Code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            helperText="Prototype: any 6 digits work."
            value={code}
            onChange={(change) => setCode(change.target.value.replace(/\D/g, ''))}
          />
        </div>
      )}
    </Modal>
  );
}
