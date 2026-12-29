import { Button, TableCell } from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useSelectedRow } from '../components/articleActions';
import { DirectoryTable, type Column } from '../shared/DirectoryTable';
import { QueryBoundary } from '../shared/QueryBoundary';
import { ExceptionSide, GroupSide, GroupsOverview, MemberSide, NewGroupSide } from './GroupSides';
import { ListAndSide } from './ListAndSide';
import { MEMBER_KIND, useGroups, type Groups, type Member } from './useGroups';

function Members({ groups, members }: { groups: Groups; members: Member[] }) {
  const [selected, select] = useSelectedRow();
  const close = () => select(null);
  const toggle = (id: string) => select(id === selected ? null : id);
  const member = members.find((item) => item.id === selected);
  const group = groups.all.find((item) => item.id === selected);
  const adding = groups.canManage && (selected === 'new-group' || selected === 'new-exception');
  const rank = (row: Member) => groups.groups.findIndex((item) => item.id === groups.groupOf(row)?.id);

  const columns: Column<Member>[] = [
    {
      key: 'name',
      header: 'Who',
      sortValue: (row) => row.name,
      render: (row) => (
        <button
          type="button"
          className={`mj-link-button cds--link${row.id === selected ? ' inv-row-selected' : ''}`}
          aria-current={row.id === selected ? 'true' : undefined}
          onClick={() => toggle(row.id)}
        >
          {row.name}
        </button>
      ),
    },
    { key: 'kind', header: 'Applies to', sortValue: (row) => row.kind, render: (row) => MEMBER_KIND[row.kind] },
  ];
  const head = (id: string) => {
    const shown = groups.groups.find((item) => item.id === id);
    if (!shown) return <TableCell colSpan={columns.length} />;
    const own = shown.rules.filter((rule) => rule.active).length;
    return (
      <TableCell colSpan={columns.length}>
        <div className="inv-head">
          <h2>
            <button type="button" onClick={() => toggle(id)}>
              {shown.name}
            </button>
          </h2>
          <span>
            {groups.rule(shown)}
            {!shown.isDefault && ` · ${own} own ${own === 1 ? 'price' : 'prices'}`}
          </span>
        </div>
      </TableCell>
    );
  };

  const side = member ? (
    <MemberSide key={member.id} member={member} groups={groups} onClose={close} />
  ) : group ? (
    <GroupSide key={group.id} group={group} groups={groups} members={members} onPick={select} onClose={close} />
  ) : adding && selected === 'new-group' ? (
    <NewGroupSide onDone={select} onClose={close} />
  ) : adding ? (
    <ExceptionSide groups={groups} members={members} onDone={select} onClose={close} />
  ) : (
    <GroupsOverview groups={groups} onPick={select} />
  );
  return (
    <ListAndSide chosen={Boolean(member ?? group) || adding} label="Price group details" side={side}>
      <DirectoryTable
        id="price-groups"
        urlPrefix=""
        label="Who pays what"
        columns={columns}
        rows={members}
        totalCount={members.length}
        searchText={(row) => `${row.name} ${groups.groupOf(row)?.name ?? ''}`}
        defaultSort={{ key: 'order', direction: 'ASC' }}
        pageSizes={[50, 100]}
        onRowClick={(row) => toggle(row.id)}
        groups={{ of: (row) => groups.groupOf(row)?.id ?? '', head, rank }}
        toolbarAction={
          groups.canManage ? (
            <>
              <Button kind="ghost" renderIcon={Add} onClick={() => select('new-exception')}>
                Add exception
              </Button>
              <Button renderIcon={Add} onClick={() => select('new-group')}>
                New group
              </Button>
            </>
          ) : undefined
        }
        empty={{ title: 'Nobody to price yet', description: 'Roles and kinds of organizations are listed here.' }}
      />
    </ListAndSide>
  );
}

/** Who pays which prices: roles, kinds of organizations and exceptions under the price group they are in. */
export function GroupsTab() {
  const groups = useGroups();
  return (
    <QueryBoundary query={groups.pricing} errorMessage="The price groups could not be loaded.">
      {() => (
        <QueryBoundary query={groups.members} errorMessage="Who is in the price groups could not be loaded.">
          {(members) => <Members groups={groups} members={members} />}
        </QueryBoundary>
      )}
    </QueryBoundary>
  );
}
