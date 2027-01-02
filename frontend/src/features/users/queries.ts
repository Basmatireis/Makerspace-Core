import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../api/http-client';
import type { ListPeopleParams, Person, PersonalDashboard } from '../../api/generated/models';
import {
  getPerson,
  getPersonBalance,
  getPersonMakerspaceStatus,
  listPeople,
  listPeopleRoleOptions,
} from '../../api/generated/people/people';
import { namedPerson, type PersonChoice } from './personAddress';
import type { PickerSource } from './PersonPicker';

export const peopleKeys = {
  all: ['people'] as const,
  lists: () => [...peopleKeys.all, 'list'] as const,
  list: (params: ListPeopleParams) => [...peopleKeys.lists(), params] as const,
  details: () => [...peopleKeys.all, 'detail'] as const,
  detail: (personId: string) => [...peopleKeys.details(), personId] as const,
  roleOptions: () => [...peopleKeys.all, 'role-options'] as const,
};

export function peopleListOptions(params: ListPeopleParams) {
  return queryOptions({
    queryKey: peopleKeys.list(params),
    queryFn: ({ signal }) => listPeople(params, { signal }),
  });
}

// Role names for the People list filter, readable with people.read.all and without roles.read.
export const peopleRoleOptions = queryOptions({
  queryKey: peopleKeys.roleOptions(),
  queryFn: ({ signal }) => listPeopleRoleOptions({ signal }),
  select: (list) => list.items,
});

export function personOptions(personId: string) {
  return queryOptions({
    queryKey: peopleKeys.detail(personId),
    queryFn: ({ signal }) => getPerson(personId, { signal }),
  });
}

/** What ties a person to the makerspace: open days, room access, Lab Rules, last visit, groups. */
export function personStatusOptions(personId: string) {
  return queryOptions({
    queryKey: [...peopleKeys.detail(personId), 'makerspace-status'],
    queryFn: ({ signal }) => getPersonMakerspaceStatus(personId, { signal }),
  });
}

/** DRAFT: GET /people/{personId}/statistics does not exist yet. */
export function personStatisticsOptions(personId: string) {
  return queryOptions({
    queryKey: [...peopleKeys.detail(personId), 'statistics'],
    queryFn: ({ signal }) => apiFetch<PersonalDashboard>(`/api/v1/people/${personId}/statistics`, { signal }),
  });
}

/** What a person still has to pay. Needs `orders.read`. */
export function personBalanceOptions(personId: string) {
  return queryOptions({
    queryKey: [...peopleKeys.detail(personId), 'balance'],
    queryFn: ({ signal }) => getPersonBalance(personId, { signal }),
    staleTime: 60_000,
  });
}

/** Somebody chosen from everybody, with the whole record for what comes next. */
export type PickedPerson = PersonChoice & { checkedInAt?: string; person: Person };

/** Everybody, for the pickers of people who may read them all. */
export const peopleSource: PickerSource<PickedPerson> = {
  queryKey: [...peopleKeys.lists(), 'picker'],
  search: async ({ search, checkedIn, limit = 25 }, options) => {
    const page = await listPeople({ search, checkedIn, pageSize: Math.min(limit, 100) }, options);
    return {
      items: page.items.map((person) => ({
        id: person.id,
        checkedInAt: person.checkedInAt,
        ...namedPerson(person),
        person,
      })),
    };
  },
  itemKey: (person) => person.id,
};

export async function refreshPersonData(queryClient: QueryClient, personId: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: peopleKeys.lists() }),
    queryClient.invalidateQueries({ queryKey: peopleKeys.detail(personId) }),
  ]);
}
