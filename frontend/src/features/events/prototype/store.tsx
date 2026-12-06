/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: the provider and its hook belong together */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  initialEvents,
  ME,
  type Attendance,
  type AttendTarget,
  type Helper,
  type Persona,
  type Policy,
  type ProtoEvent,
} from './model';

/**
 * PROTOTYPE: in-memory state for the events prototype. Lives as long as the browser tab; nothing is saved. The
 * "view as" persona stands in for the permissions the real page would read from the signed-in person.
 */
type Store = {
  /** False when an outer shell shows the prototype strip itself (the standalone build puts it in its header). */
  inlineBar: boolean;
  events: ProtoEvent[];
  persona: Persona;
  setPersona: (persona: Persona) => void;
  join: (positionId: string) => void;
  leave: (positionId: string, helperId?: string) => void;
  assign: (positionId: string, helper: Helper) => void;
  find: (eventId: string) => ProtoEvent | undefined;
  /** Registers an attendee; without a helper it registers the signed-in person. A string target is the whole event. */
  attend: (target: string | AttendTarget, helper?: Helper) => void;
  unattend: (target: string | AttendTarget, helperId?: string) => void;
  setPositionPolicy: (positionId: string, policy: Policy) => void;
  setAttendance: (target: string | AttendTarget, attendance: Attendance | null) => void;
  setSessionPublic: (eventId: string, sessionId: string, isPublic: boolean) => void;
  /** The edit dialogs: replace an event with a changed copy, or add a new one. */
  updateEvent: (eventId: string, change: (event: ProtoEvent) => ProtoEvent) => void;
  createEvent: (event: ProtoEvent) => void;
  /** The shift whose edit dialog is open; the page renders it, so it can close the side sheet first. */
  editingShift: string | null;
  setEditingShift: (shiftId: string | null) => void;
};

const asTarget = (target: string | AttendTarget): AttendTarget =>
  typeof target === 'string' ? { eventId: target } : target;

/** Changes the attendance of the event, a session or a shift. */
function mapAttendance(
  events: ProtoEvent[],
  raw: string | AttendTarget,
  change: (attendance: Attendance | null) => Attendance | null,
) {
  const target = asTarget(raw);
  return mapEvent(events, target.eventId, (event) => {
    if (target.sessionId)
      return {
        ...event,
        sessions: event.sessions.map((item) =>
          item.id === target.sessionId ? { ...item, attendance: change(item.attendance ?? null) } : item,
        ),
      };
    if (target.shiftId)
      return {
        ...event,
        shifts: event.shifts.map((item) =>
          item.id === target.shiftId ? { ...item, attendance: change(item.attendance ?? null) } : item,
        ),
      };
    return { ...event, attendance: change(event.attendance) };
  });
}

function mapEvent(events: ProtoEvent[], eventId: string, change: (event: ProtoEvent) => ProtoEvent) {
  return events.map((event) => (event.id === eventId ? change(event) : event));
}

const StoreContext = createContext<Store | null>(null);

// Module-level so the state survives navigating between the prototype routes (and the public page).
let saved: { events: ProtoEvent[]; persona: Persona } | null = null;

function mapPositions(events: ProtoEvent[], positionId: string, change: (helpers: Helper[]) => Helper[]) {
  return events.map((event) => ({
    ...event,
    shifts: event.shifts.map((shift) => ({
      ...shift,
      positions: shift.positions.map((item) =>
        item.id === positionId ? { ...item, helpers: change(item.helpers) } : item,
      ),
    })),
  }));
}

export function PrototypeProvider({ children, inlineBar = true }: { children: ReactNode; inlineBar?: boolean }) {
  const outer = useContext(StoreContext);
  const [state, setState] = useState(() => saved ?? { events: initialEvents(), persona: 'supervisor' as Persona });
  const [editingShift, setEditingShift] = useState<string | null>(null);
  const update = useCallback((next: (current: typeof state) => typeof state) => {
    setState((current) => {
      const value = next(current);
      saved = value;
      return value;
    });
  }, []);
  const store = useMemo<Store>(
    () => ({
      inlineBar,
      editingShift,
      setEditingShift,
      events: state.events,
      persona: state.persona,
      setPersona: (persona) => update((current) => ({ ...current, persona })),
      join: (positionId) =>
        update((current) => ({
          ...current,
          events: mapPositions(current.events, positionId, (helpers) =>
            helpers.some((helper) => helper.id === ME.id) ? helpers : [...helpers, ME],
          ),
        })),
      leave: (positionId, helperId = ME.id) =>
        update((current) => ({
          ...current,
          events: mapPositions(current.events, positionId, (helpers) =>
            helpers.filter((helper) => helper.id !== helperId),
          ),
        })),
      assign: (positionId, helper) =>
        update((current) => ({
          ...current,
          events: mapPositions(current.events, positionId, (helpers) =>
            helpers.some((item) => item.id === helper.id) ? helpers : [...helpers, helper],
          ),
        })),
      find: (eventId) => state.events.find((event) => event.id === eventId),
      attend: (target, helper = { ...ME, kind: 'member' }) =>
        update((current) => ({
          ...current,
          events: mapAttendance(current.events, target, (attendance) =>
            attendance && !attendance.attendees.some((item) => item.id === helper.id)
              ? { ...attendance, attendees: [...attendance.attendees, helper] }
              : attendance,
          ),
        })),
      unattend: (target, helperId = ME.id) =>
        update((current) => ({
          ...current,
          events: mapAttendance(current.events, target, (attendance) =>
            attendance
              ? { ...attendance, attendees: attendance.attendees.filter((item) => item.id !== helperId) }
              : null,
          ),
        })),
      setPositionPolicy: (positionId, policy) =>
        update((current) => ({
          ...current,
          events: current.events.map((event) => ({
            ...event,
            shifts: event.shifts.map((shift) => ({
              ...shift,
              positions: shift.positions.map((item) => (item.id === positionId ? { ...item, policy } : item)),
            })),
          })),
        })),
      setSessionPublic: (eventId, sessionId, isPublic) =>
        update((current) => ({
          ...current,
          events: mapEvent(current.events, eventId, (event) => ({
            ...event,
            sessions: event.sessions.map((session) => (session.id === sessionId ? { ...session, isPublic } : session)),
          })),
        })),
      updateEvent: (eventId, change) =>
        update((current) => ({ ...current, events: mapEvent(current.events, eventId, change) })),
      createEvent: (event) => update((current) => ({ ...current, events: [...current.events, event] })),
      setAttendance: (target, attendance) =>
        update((current) => ({ ...current, events: mapAttendance(current.events, target, () => attendance) })),
    }),
    [state, update, inlineBar, editingShift],
  );
  // A page inside a shell that already provides the store shares its state.
  if (outer) return <>{children}</>;
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function usePrototype(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('usePrototype needs a PrototypeProvider');
  return store;
}
