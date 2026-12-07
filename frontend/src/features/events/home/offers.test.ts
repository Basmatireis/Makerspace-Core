import { describe, expect, it } from 'vitest';
import { participationFixture, sessionFixture } from '../testData';
import { freePlacesOf, nextStartOf, offersOf } from './model';

const now = Date.parse('2026-11-01T12:00:00Z');

describe('free places for the dashboard', () => {
  it('offers joinable positions and open registrations within the window, soonest first', () => {
    const event = participationFixture({
      sessions: [sessionFixture({ startsAt: '2026-11-01T18:00:00Z', endsAt: '2026-11-01T20:00:00Z' })],
      attendance: [
        {
          id: '0192f6f8-743e-7c77-a349-cd07c3e8b0aa',
          eventId: participationFixture().eventId,
          sessionId: null,
          shiftId: null,
          capacity: 10,
          eligibilityMode: 'anyone',
          roles: [],
          trainings: [],
          publicSignup: 'none',
          isPublic: false,
          attendeeCount: 2,
          myAttendeeId: null,
          missingRoles: false,
          missingTrainings: [],
          attendees: null,
          version: 1,
          createdAt: '2026-10-04T12:00:00Z',
          updatedAt: '2026-10-04T12:00:00Z',
        },
      ],
    });
    const offers = offersOf([event], now, 14);
    // The registration (today 18:00) comes before the shift (2 Nov); only the joinable position is offered.
    expect(offers.map((offer) => offer.kind)).toEqual(['registration', 'shift']);
    expect(offers[1].kind === 'shift' && offers[1].position.name).toBe('Bartender');
    expect(offersOf([event], now, 0)).toEqual([]);
    expect(offersOf([{ ...event, canSignup: false }], now, 14)).toEqual([]);
  });

  it('counts free places and finds the next date of a pinned event', () => {
    const event = participationFixture();
    expect(freePlacesOf(event, now)).toBe(3);
    expect(nextStartOf(event, now)?.startsAt).toBe(event.sessions[0].startsAt);
    expect(nextStartOf(event, Date.parse('2030-01-01T00:00:00Z'))).toBeNull();
  });
});
