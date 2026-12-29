import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listPricingMembers,
  orderPricingGroups,
  setBillingPartyPricingGroup,
  setPricingMember,
} from '../../../api/generated/pricing/pricing';
import type { OrganizationKind, PricingGroup, PricingMembers } from '../../../api/generated/models';
import { organizationKinds } from '../../organizations/presentation';
import { machineLogbookKeys, pricingQuery, processesQuery } from '../queries';
import { useCan } from '../shared/useCan';

/** Someone who pays as a price group: a role, a kind of organization, or one organization as an exception. */
export type Member = {
  /** For the list and the address of the page. */
  id: string;
  kind: 'role' | 'kind' | 'organization';
  name: string;
  /** Null pays the normal prices. */
  groupId: string | null;
  /** Of an exception: the version of its assignment. */
  version: number;
  target: string;
};

export const MEMBER_KIND: Record<Member['kind'], string> = {
  role: 'Everyone with this role',
  kind: 'All organizations of this kind',
  organization: 'This organization',
};
/** The labels of the organizations page, for several of them. */
const KINDS: Record<OrganizationKind, string> = {
  company: 'Companies',
  institute: 'Institutes',
  association: 'Associations',
  other: 'Other organizations',
};

export const membersOf = (data: PricingMembers): Member[] => [
  ...data.roles.map((role) => ({
    id: `role-${role.roleId}`,
    kind: 'role' as const,
    name: role.name,
    groupId: role.pricingGroupId,
    version: 0,
    target: role.roleId as string,
  })),
  ...organizationKinds.map((kind) => ({
    id: `kind-${kind}`,
    kind: 'kind' as const,
    name: KINDS[kind],
    groupId: data.organizationKinds.find((item) => item.kind === kind)?.pricingGroupId ?? null,
    version: 0,
    target: kind,
  })),
  ...data.organizations.map((organization) => ({
    id: `org-${organization.organizationId}`,
    kind: 'organization' as const,
    name: organization.name,
    groupId: organization.pricingGroupId as string,
    version: organization.version,
    target: organization.organizationId as string,
  })),
];

const ORDINALS = ['first', 'second', 'third'];

export function useGroups() {
  const can = useCan();
  const pricing = useQuery(pricingQuery());
  const members = useQuery({
    queryKey: [...machineLogbookKeys.pricing(), 'members'],
    queryFn: () => listPricingMembers(),
    select: membersOf,
  });
  const processes = useQuery({ ...processesQuery(), enabled: can('machines.read') });
  // In the order they count, the normal prices last. Groups nobody uses any more stay out of the choices.
  const all = [...(pricing.data?.items ?? [])];
  const groups = all.filter((group) => group.active);
  const normal = groups.find((group) => group.isDefault);
  return {
    pricing,
    members,
    all,
    groups,
    normal,
    processes: processes.data?.items ?? [],
    canManage: can('pricing.manage'),
    groupOf: (member: Member) => groups.find((group) => group.id === member.groupId) ?? normal,
    /** When a group counts, in words. */
    rule: (group: PricingGroup) => {
      if (group.isDefault) return 'everyone else, normal prices';
      if (!group.active) return 'not in use';
      const at = groups.indexOf(group);
      return `counts ${ORDINALS[at] ?? `as number ${at + 1}`}`;
    },
  };
}
export type Groups = ReturnType<typeof useGroups>;

/** Puts someone into a price group. Without a group an exception goes away, everyone else pays the normal prices. */
export function useSetGroup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ member, groupId }: { member: Member; groupId: string | null }) => {
      if (member.kind === 'organization')
        await setBillingPartyPricingGroup({
          party: { kind: 'organization', id: member.target },
          pricingGroupId: groupId,
          expectedVersion: member.version,
        });
      else
        await setPricingMember({
          ...(member.kind === 'role'
            ? { roleId: member.target }
            : { organizationKind: member.target as OrganizationKind }),
          pricingGroupId: groupId,
        });
    },
    onSettled: () => client.invalidateQueries({ queryKey: machineLogbookKeys.all }),
  });
}

/** Lets a group count one place earlier or later. */
export function useMoveGroup(all: readonly PricingGroup[]) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ group, by }: { group: PricingGroup; by: -1 | 1 }) => {
      const order = all.filter((item) => !item.isDefault);
      const inUse = order.filter((item) => item.active);
      const other = inUse[inUse.indexOf(group) + by];
      const ids = order.map((item) => (item === group ? other.id : item === other ? group.id : item.id));
      return orderPricingGroups({ pricingGroupIds: ids });
    },
    onSettled: () => client.invalidateQueries({ queryKey: machineLogbookKeys.all }),
  });
}
