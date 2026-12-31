import type { EventAttendance, EventParticipation } from '../../api/generated/models';
import { isClosed } from './logic';

/** The registration an event link points to (`?invitation=`), as the notification about an invitation carries it. */
export const INVITATION_PARAM = 'invitation';

const INVITATION_LINK = /^\/events\/([0-9a-f-]{36})\?invitation=([0-9a-f-]{36})$/;

/** The event and registration behind the link of an invitation's notification, or null for any other link. */
export function parseInvitationLink(link: string | null | undefined): { eventId: string; attendanceId: string } | null {
  const match = link ? INVITATION_LINK.exec(link) : null;
  return match ? { eventId: match[1], attendanceId: match[2] } : null;
}

export type OwnInvitation = {
  attendance: EventAttendance;
  /** The programme item or shift; undefined for the whole event. */
  item?: string;
  startsAt?: string;
  endsAt?: string;
  /** Why it can no longer be answered, or null while it can. */
  closed: string | null;
};

/** The signed-in member's invitations to an event's registrations with what they are for, by start. */
export function ownInvitations(participation: EventParticipation, now: number): OwnInvitation[] {
  return participation.attendance
    .filter((attendance) => attendance.invitation)
    .map((attendance): OwnInvitation => {
      const session = participation.sessions.find((item) => item.id === attendance.sessionId);
      const shift = participation.shifts.find((item) => item.id === attendance.shiftId);
      const target = session ?? shift;
      const whole = !attendance.sessionId && !attendance.shiftId;
      const parts = whole
        ? [...participation.sessions.filter((item) => item.status !== 'cancelled'), ...participation.shifts]
        : target
          ? [target]
          : [];
      const startsAt = parts.map((part) => part.startsAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
      const endsAt = parts.map((part) => part.endsAt).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      let closed: string | null = null;
      if (participation.status === 'cancelled') closed = 'This event was cancelled.';
      else if (session?.status === 'cancelled') closed = 'This was cancelled.';
      else if (isClosed(participation.status) || (endsAt && Date.parse(endsAt) <= now))
        closed = 'This is already over.';
      return {
        attendance,
        item: whole ? undefined : session ? session.name || 'Programme item' : shift?.name,
        startsAt,
        endsAt,
        closed,
      };
    })
    .sort(
      (a, b) => (a.startsAt ? Date.parse(a.startsAt) : Infinity) - (b.startsAt ? Date.parse(b.startsAt) : Infinity),
    );
}
