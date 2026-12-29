import { useState } from 'react';
import { Button, ComboBox, OverflowMenuItem, RadioButton, RadioButtonGroup, TextInput } from '@carbon/react';
import { Add, ArrowDown, ArrowRight, ArrowUp } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  createPricingGroup,
  deletePricingGroup,
  setBillingPartyPricingGroup,
  updatePricingGroup,
} from '../../../api/generated/pricing/pricing';
import type { PricingGroup, PricingRule } from '../../../api/generated/models';
import { DetailPanel } from '../../../app/components/DetailPanel';
import { organizationsQuery } from '../../organizations/queries';
import { unitLabel } from '../components/inventoryShared';
import { machineLogbookKeys } from '../queries';
import { inventorySelectionPath, processPath } from '../shared/paths';
import { PanelHero } from './PanelHero';
import { rateNumber } from './PriceLines';
import { PropertyLine } from './PropertyLine';
import { MEMBER_KIND, useMoveGroup, useSetGroup, type Groups, type Member } from './useGroups';

type Choice = { id: string; label: string };
const FIRST = 6;

function PaysAs({
  id,
  groups,
  value,
  disabled,
  onChange,
}: {
  id: string;
  groups: Groups;
  value: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <RadioButtonGroup
      legendText="Pays as"
      name={id}
      orientation="vertical"
      valueSelected={value}
      disabled={disabled}
      onChange={(next) => onChange(String(next))}
    >
      {groups.groups.map((group) => (
        <RadioButton
          key={group.id}
          id={`${id}-${group.id}`}
          value={group.id}
          labelText={
            <span className="inv-double">
              {group.name}
              <small>{groups.rule(group)}</small>
            </span>
          }
        />
      ))}
    </RadioButtonGroup>
  );
}

/** A role, a kind of organization or one organization: which group it pays as. */
export function MemberSide({ member, groups, onClose }: { member: Member; groups: Groups; onClose: () => void }) {
  const put = useSetGroup();
  return (
    <DetailPanel className="inv-side">
      <PanelHero
        title={member.name}
        subtitle={MEMBER_KIND[member.kind]}
        onClose={onClose}
        menu={[
          member.kind === 'organization' && groups.canManage && (
            <OverflowMenuItem
              key="remove"
              itemText="Remove exception"
              onClick={() => put.mutate({ member, groupId: null }, { onSuccess: onClose })}
            />
          ),
        ]}
      />
      <section>
        <PaysAs
          id="pays-as"
          groups={groups}
          value={groups.groupOf(member)?.id ?? ''}
          disabled={!groups.canManage || put.isPending}
          onChange={(groupId) => put.mutate({ member, groupId })}
        />
        {put.isError && <p className="inv-problem">Not saved. {put.error.message}</p>}
      </section>
      <section>
        <p className="inv-quiet">
          {member.kind === 'role'
            ? 'Someone with several roles pays as the group that counts first. Jobs that already have a price keep it.'
            : member.kind === 'kind'
              ? 'An exception for one organization counts instead.'
              : 'Counts instead of what its kind pays.'}
        </p>
      </section>
    </DetailPanel>
  );
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true });

/** The prices a group has of its own, each with a link to where it stands. */
function OwnPrices({ group, groups }: { group: PricingGroup; groups: Groups }) {
  const [all, setAll] = useState(false);
  const describe = (rule: PricingRule) => {
    if (rule.kind === 'stock_article')
      return {
        name: rule.materialName ?? 'Article',
        unit: rule.materialUnit ? unitLabel(rule.materialUnit) : 'unit',
        to: inventorySelectionPath('articles', rule.materialId ?? ''),
      };
    if (rule.kind === 'material')
      return {
        name: [rule.materialTypeName, rule.materialTypeVariantName].filter(Boolean).join(' '),
        unit: rule.materialUnit ? unitLabel(rule.materialUnit) : 'unit',
        to: inventorySelectionPath('types', rule.materialTypeId ?? ''),
      };
    const process = groups.processes.find((item) => item.id === rule.processId);
    const measure = process?.measures.find((item) => item.key === rule.measure);
    return {
      name: `${process?.name ?? 'Process'}, ${rule.kind === 'machine_runtime' ? 'machine time' : (measure?.label ?? rule.measure ?? '')}`,
      unit: rule.kind === 'machine_runtime' ? 'h' : `${rule.blockSize ?? 1} ${measure?.unit ?? ''}`.trim(),
      to: processPath(rule.processId ?? undefined),
    };
  };
  const rules = group.rules
    .filter((rule) => rule.active)
    .map((rule) => ({ ...describe(rule), id: rule.id, rate: Number(rule.rate) }))
    .sort(byName);
  if (rules.length === 0)
    return (
      <p className="inv-quiet">
        None yet, so it pays the normal prices. Set them at an article, a category or a process.
      </p>
    );
  return (
    <>
      <div className="inv-lines">
        {(all ? rules : rules.slice(0, FIRST)).map((rule) => (
          <Link key={rule.id} className="inv-line" to={rule.to}>
            <span>{rule.name}</span>
            <b>
              {rateNumber(rule.rate)} / {rule.unit}
            </b>
            <ArrowRight aria-hidden="true" />
          </Link>
        ))}
      </div>
      {!all && rules.length > FIRST && (
        <button type="button" className="cds--link" onClick={() => setAll(true)}>
          Show all {rules.length}
        </button>
      )}
    </>
  );
}

const MEMBER_WORD: Record<Member['kind'], string> = { role: 'Role', kind: 'Kind', organization: 'Exception' };

/** A price group: its name, when it counts, who is in it and the prices it has of its own. */
export function GroupSide({
  group,
  groups,
  members,
  onPick,
  onClose,
}: {
  group: PricingGroup;
  groups: Groups;
  members: readonly Member[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: machineLogbookKeys.all });
  const [removing, setRemoving] = useState(false);
  const put = useSetGroup();
  const move = useMoveGroup(groups.all);
  const update = useMutation({
    mutationFn: (change: { name?: string; active?: boolean }) =>
      updatePricingGroup(group.id, {
        expectedVersion: group.version,
        name: group.name,
        description: group.description ?? null,
        active: group.active,
        isDefault: group.isDefault,
        ...change,
      }),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: () => deletePricingGroup(group.id, { expectedVersion: group.version }),
    onSuccess: async () => {
      onClose();
      await refresh();
    },
  });
  const { canManage } = groups;
  const at = groups.groups.indexOf(group);
  const mine = members.filter((member) => groups.groupOf(member)?.id === group.id);
  const others: Choice[] = members
    .filter((member) => groups.groupOf(member)?.id !== group.id)
    .map((member) => ({ id: member.id, label: member.name }));
  const count = group.rules.filter((rule) => rule.active).length;

  return (
    <DetailPanel className="inv-side">
      <PanelHero
        title={group.name}
        subtitle={group.isDefault ? 'Everyone who is in no other group' : `Price group, ${groups.rule(group)}`}
        onClose={onClose}
        menu={[
          canManage && !group.active && (
            <OverflowMenuItem key="use" itemText="Use again" onClick={() => update.mutate({ active: true })} />
          ),
          canManage && !group.isDefault && (
            <OverflowMenuItem key="delete" itemText="Delete group" isDelete onClick={() => setRemoving(true)} />
          ),
        ]}
      />
      {removing ? (
        <div className="inv-book">
          <h3>Delete {group.name}?</h3>
          <p>
            {count > 0 && `Its ${count} own ${count === 1 ? 'price goes' : 'prices go'} away. `}
            Everyone in it pays the normal prices. Jobs and orders that already have a price keep it.
          </p>
          {remove.isError && <p className="inv-problem">Not deleted. {remove.error.message}</p>}
          <div className="inv-book__two">
            <Button kind="secondary" size="md" onClick={() => setRemoving(false)}>
              Cancel
            </Button>
            <Button kind="danger" size="md" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Delete
            </Button>
          </div>
        </div>
      ) : (
        <>
          <section>
            <div className="inv-lines">
              <PropertyLine
                id="group-name"
                label="Name"
                value={group.name}
                empty="Add"
                validate={(text) => (text ? null : 'Enter a name')}
                onSave={canManage ? (name) => update.mutateAsync({ name }) : undefined}
              />
            </div>
            {canManage && at >= 0 && !group.isDefault && groups.groups.length > 2 && (
              <div className="inv-book__two">
                <Button
                  size="md"
                  kind="tertiary"
                  renderIcon={ArrowUp}
                  disabled={at === 0 || move.isPending}
                  onClick={() => move.mutate({ group, by: -1 })}
                >
                  Count earlier
                </Button>
                <Button
                  size="md"
                  kind="tertiary"
                  renderIcon={ArrowDown}
                  disabled={at >= groups.groups.length - 2 || move.isPending}
                  onClick={() => move.mutate({ group, by: 1 })}
                >
                  Count later
                </Button>
              </div>
            )}
            {(move.isError || update.isError) && (
              <p className="inv-problem">Not saved. {(move.error ?? update.error)?.message}</p>
            )}
          </section>
          {group.active && (
            <section>
              <h3>Who is in it</h3>
              {mine.length > 0 && (
                <div className="inv-lines">
                  {mine.map((member) => (
                    <button key={member.id} type="button" className="inv-line" onClick={() => onPick(member.id)}>
                      <span>{member.name}</span>
                      <em>{MEMBER_WORD[member.kind]}</em>
                      <ArrowRight aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
              {canManage && (
                <ComboBox<Choice>
                  // A fresh field after every addition.
                  key={mine.length}
                  id="group-add"
                  aria-label="Add someone"
                  placeholder="Add a role or organization"
                  size="md"
                  items={others}
                  itemToString={(item) => item?.label ?? ''}
                  disabled={put.isPending}
                  onChange={({ selectedItem }) => {
                    const member = members.find((item) => item.id === selectedItem?.id);
                    if (member) put.mutate({ member, groupId: group.id });
                  }}
                />
              )}
              {put.isError && <p className="inv-problem">Not saved. {put.error.message}</p>}
            </section>
          )}
          <section>
            <h3>{group.isDefault ? 'Normal prices' : `Own prices${count ? ` (${count})` : ''}`}</h3>
            {group.isDefault ? (
              <p className="inv-quiet">They stand at each article, category and process.</p>
            ) : (
              <OwnPrices group={group} groups={groups} />
            )}
          </section>
        </>
      )}
    </DetailPanel>
  );
}

/** An organization that does not pay what its kind pays. */
export function ExceptionSide({
  groups,
  members,
  onDone,
  onClose,
}: {
  groups: Groups;
  members: readonly Member[];
  onDone: (id: string) => void;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<Choice | null>(null);
  const [groupId, setGroupId] = useState<string>(groups.groups[0]?.id ?? '');
  const [tried, setTried] = useState(false);
  const organizations = useQuery(organizationsQuery({ page: 1, pageSize: 25, ...(search && { search }) }));
  const free = (organizations.data?.items ?? [])
    .filter((item) => !members.some((member) => member.target === item.id))
    .map((item) => ({ id: item.id as string, label: item.name, version: item.pricingGroupAssignmentVersion }));
  const add = useMutation({
    mutationFn: (organization: (typeof free)[number]) =>
      setBillingPartyPricingGroup({
        party: { kind: 'organization', id: organization.id },
        pricingGroupId: groupId,
        expectedVersion: organization.version,
      }),
    onSuccess: async (_done, organization) => {
      await client.invalidateQueries({ queryKey: machineLogbookKeys.all });
      onDone(`org-${organization.id}`);
    },
  });
  return (
    <DetailPanel className="inv-side">
      <PanelHero
        title="Add exception"
        subtitle="An organization that pays differently from its kind"
        onClose={onClose}
      />
      <form
        className="inv-book"
        onSubmit={(event) => {
          event.preventDefault();
          const organization = free.find((item) => item.id === chosen?.id);
          if (organization) add.mutate(organization);
          else setTried(true);
        }}
      >
        <ComboBox<Choice>
          id="exception-organization"
          titleText="Organization"
          placeholder="Search organizations"
          items={free}
          itemToString={(item) => item?.label ?? ''}
          selectedItem={chosen}
          invalid={tried && !chosen}
          invalidText="Choose an organization"
          onInputChange={(text) => setSearch(text === chosen?.label ? '' : text.trim())}
          onChange={({ selectedItem }) => setChosen(selectedItem ?? null)}
        />
        <PaysAs id="exception-as" groups={groups} value={groupId} onChange={setGroupId} />
        {add.isError && <p className="inv-problem">Not added. {add.error.message}</p>}
        <div className="inv-book__two">
          <Button kind="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="md" disabled={add.isPending}>
            Add
          </Button>
        </div>
      </form>
    </DetailPanel>
  );
}

/** A new group counts after the ones there are, until somebody moves it. */
export function NewGroupSide({ onDone, onClose }: { onDone: (id: string) => void; onClose: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [tried, setTried] = useState(false);
  const add = useMutation({
    mutationFn: () => createPricingGroup({ name: name.trim(), isDefault: false }),
    onSuccess: async (group) => {
      await client.invalidateQueries({ queryKey: machineLogbookKeys.all });
      onDone(group.id);
    },
  });
  return (
    <DetailPanel className="inv-side">
      <PanelHero title="New group" subtitle="Pays the normal prices until it has its own" onClose={onClose} />
      <form
        className="inv-book"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) add.mutate();
          else setTried(true);
        }}
      >
        <TextInput
          id="new-group-name"
          labelText="Name"
          autoComplete="off"
          maxLength={120}
          value={name}
          invalid={(tried && !name.trim()) || add.isError}
          invalidText={add.error?.message ?? 'Enter a name'}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="inv-book__two">
          <Button kind="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="md" disabled={add.isPending}>
            Add group
          </Button>
        </div>
      </form>
    </DetailPanel>
  );
}

/** What the panel shows while nobody is chosen: the groups in the order they count. */
export function GroupsOverview({ groups, onPick }: { groups: Groups; onPick: (id: string) => void }) {
  return (
    <DetailPanel className="inv-side">
      <section>
        <h3>Price groups</h3>
        <div className="inv-lines">
          {[...groups.groups, ...groups.all.filter((group) => !group.active)].map((group) => (
            <button key={group.id} type="button" className="inv-line inv-line--tall" onClick={() => onPick(group.id)}>
              <span className="inv-double">
                {group.name}
                <small>{groups.rule(group)}</small>
              </span>
              <span />
              <ArrowRight aria-hidden="true" />
            </button>
          ))}
        </div>
        {groups.canManage && (
          <Button size="md" kind="tertiary" renderIcon={Add} onClick={() => onPick('new-group')}>
            New group
          </Button>
        )}
      </section>
      <section>
        <p className="inv-quiet">
          Whoever is in several groups pays as the one that counts first. The prices themselves stand at each article,
          category and process.
        </p>
      </section>
    </DetailPanel>
  );
}
