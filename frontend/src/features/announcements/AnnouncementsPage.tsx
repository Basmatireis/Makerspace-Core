import './styles.scss';
import { Fragment, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Search,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  Tag,
} from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { updateAnnouncementSource } from '../../api/generated/announcements/announcements';
import type { Announcement, AnnouncementList, AnnouncementSourceSetting } from '../../api/generated/models';
import { stopSignageAnnouncement } from '../../api/generated/signage/signage';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { DetailPanel } from '../../app/components/DetailPanel';
import { PageShell } from '../../app/PageShell';
import { useNotify } from '../../app/toasts';
import { UnsavedChangesDialog } from '../../app/UnsavedChangesDialog';
import { useNow } from '../../app/useNow';
import { useUnsavedChanges } from '../../app/useUnsavedChanges';
import { useCurrentUser } from '../auth/auth';
import { hasPermission } from '../auth/permissions';
import { announcementsQuery as signageAnnouncementsQuery, signageKeys } from '../signage/queries';
import { errorMessage } from '../website/model';
import { QueryBoundary } from '../website/parts';
import { AnnouncementForm } from './AnnouncementForm';
import {
  AUTOMATIC_PLACES,
  compareRows,
  draftOf,
  inApp,
  newDraft,
  placeLabel,
  SOURCES,
  STATUS,
  statusOf,
  when,
  whereOf,
  type Place,
  type Row,
} from './model';
import { Places } from './Places';
import { announcementsKey, announcementsQuery } from './queries';

const NEW = 'new';
const AUTOMATIC_LOOK = newDraft([]);

/** Everything the makerspace announces, on every place. The details of a row open below it, inside the list. */
export function AnnouncementsPage() {
  const query = useQuery(announcementsQuery());
  return (
    <PageShell title="Announcements" width="wide">
      <QueryBoundary query={query} label="announcements">
        {query.data && <Announcements list={query.data} loadedAt={query.dataUpdatedAt} />}
      </QueryBoundary>
    </PageShell>
  );
}

function Announcements({ list, loadedAt }: { list: AnnouncementList; loadedAt: number }) {
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const notify = useNotify();
  // The clock ticks every 30 seconds; what was started since then is already showing.
  const now = Math.max(useNow(30_000), loadedAt);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  // While somebody edits, the form keeps the version they started from; a newer one makes the save fail.
  const [edited, setEdited] = useState<{ entry?: Announcement } | null>(null);
  const guard = useUnsavedChanges({ isDirty: edited !== null, onDiscard: () => setEdited(null) });
  // What was started on Signage before this page existed runs on and can be stopped here.
  const signage = useQuery({ ...signageAnnouncementsQuery(), enabled: hasPermission(user, 'signage.read') });

  const settingOf = (source: AnnouncementSourceSetting['source']) =>
    list.sources.find((setting) => setting.source === source);
  const placesOfSource = (source: AnnouncementSourceSetting['source']): Place[] =>
    AUTOMATIC_PLACES.filter((place) => settingOf(source)?.[place]);

  const rows: Row[] = [
    ...list.items.map((entry): Row => {
      const where = whereOf(entry, list.displays, list.roles);
      return {
        id: entry.id,
        title: inApp(entry.title),
        text: inApp(entry.text),
        german: `${entry.title.de} ${entry.text?.de ?? ''}`,
        where,
        startsAt: entry.startsAt,
        endsAt: entry.endsAt,
        status: statusOf(entry, where !== '', now),
        entry,
      };
    }),
    ...list.automatic.map((automatic): Row => {
      const places = placesOfSource(automatic.source);
      return {
        id: automatic.id,
        title: inApp(automatic.title),
        text: inApp(automatic.text),
        german: `${automatic.title.de} ${automatic.text?.de ?? ''}`,
        where: places.map(placeLabel).join(' · '),
        startsAt: automatic.startsAt,
        endsAt: automatic.endsAt,
        status: statusOf(automatic, places.length > 0, now),
        automatic,
      };
    }),
    ...(signage.data?.items ?? []).map((item): Row => ({
      id: item.id,
      title: item.rendered.title,
      text: item.rendered.body,
      where: 'Screens',
      startsAt: item.startsAt,
      endsAt: item.endsAt ?? null,
      status: statusOf({ startsAt: item.startsAt, endsAt: item.endsAt ?? null }, true, now),
      signage: { id: item.id, version: item.version },
    })),
  ]
    .filter(
      (row) =>
        row.id === openId ||
        `${row.title} ${row.text} ${row.german ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort(compareRows);

  const open = (id: string | null) => guard.requestDiscard(() => setOpenId(id));
  // What had the focus goes away with the open row, so the focus goes to the row, or to "New announcement".
  const listRef = useRef<HTMLDivElement>(null);
  const focus = (id = NEW) =>
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-focus="${id}"]`)?.focus());
  const refresh = () => queryClient.invalidateQueries({ queryKey: announcementsKey });
  const saved = (item: Announcement) => {
    setEdited(null);
    // The list shows it at once; the refetch brings what else changed.
    queryClient.setQueryData(
      announcementsQuery().queryKey,
      (before) =>
        before && {
          ...before,
          items: before.items.some(({ id }) => id === item.id)
            ? before.items.map((other) => (other.id === item.id ? item : other))
            : [item, ...before.items],
        },
    );
    setOpenId(item.id);
    focus(item.id);
    const status = statusOf(item, true, Date.now());
    notify({
      kind: 'success',
      title:
        status === 'planned'
          ? 'Announcement planned'
          : status === 'ended'
            ? 'Announcement stopped'
            : 'Announcement saved',
    });
    void refresh();
  };

  const detailOf = (row: Row) => {
    if (row.automatic) {
      const { source } = row.automatic;
      return (
        <DetailPanel>
          <div className="an-columns">
            <div className="an-fields">
              <h2>{row.title}</h2>
              {row.text && <p>{row.text}</p>}
              <p className="an-quiet">{source === 'breaks' ? 'From the break in Open Days' : 'From the event'}</p>
            </div>
            <AutomaticPlaces list={list} source={source} title={row.title} text={row.text} />
          </div>
        </DetailPanel>
      );
    }
    if (row.signage)
      return (
        <DetailPanel>
          <SignageDetail
            row={row}
            canStop={hasPermission(user, 'signage.override')}
            onStopped={() => {
              setOpenId(null);
              focus();
              notify({ kind: 'success', title: 'Announcement stopped' });
            }}
          />
        </DetailPanel>
      );
    const entry = edited?.entry ?? row.entry;
    if (!entry) return null;
    if (!entry.canEdit) {
      const draft = draftOf(entry);
      return (
        <DetailPanel>
          <div className="an-columns">
            <div className="an-fields">
              <h2>{row.title}</h2>
              {row.text && <p>{row.text}</p>}
              <p className="an-quiet">You can only read this: you may not announce on all of its places.</p>
            </div>
            {draft.places.length > 0 && (
              <Places
                id={entry.id}
                places={draft.places}
                chosen={draft.places}
                title={row.title}
                text={row.text}
                look={draft}
              />
            )}
          </div>
        </DetailPanel>
      );
    }
    return (
      <AnnouncementForm
        key={entry.id}
        entry={entry}
        status={row.status}
        list={list}
        now={now}
        onDirty={(dirty) => setEdited(dirty ? { entry } : null)}
        onSaved={saved}
        onDeleted={() => {
          setOpenId(null);
          focus();
          notify({ kind: 'success', title: 'Announcement deleted' });
          void refresh();
        }}
        onReload={() => {
          setEdited(null);
          void refresh();
        }}
      />
    );
  };

  return (
    <div className="an-page">
      <section className="an-sources" aria-label="Automatic announcements">
        {SOURCES.map(({ id, label }) => (
          <SourceFields key={id} setting={settingOf(id)} label={label} allowed={list.places} />
        ))}
      </section>
      <div className="an-list" ref={listRef}>
        <TableContainer className="list-table">
          <TableToolbar aria-label="Announcements">
            <TableToolbarContent className="an-toolbar">
              <Search
                size="lg"
                labelText="Search announcements"
                placeholder="Search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {list.places.length > 0 && (
                <Button size="lg" data-focus={NEW} renderIcon={Add} onClick={() => openId !== NEW && open(NEW)}>
                  New announcement
                </Button>
              )}
            </TableToolbarContent>
          </TableToolbar>
          <Table aria-label="Announcements" size="lg">
            <TableHead>
              <TableRow>
                <TableHeader>Announcement</TableHeader>
                <TableHeader className="an-wide">Where</TableHeader>
                <TableHeader className="an-wide">When</TableHeader>
                <TableHeader>Status</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {openId === NEW && (
                <OpenRow>
                  <AnnouncementForm
                    list={list}
                    now={now}
                    onDirty={(dirty) => setEdited(dirty ? {} : null)}
                    onCancel={() => {
                      setEdited(null);
                      setOpenId(null);
                      focus();
                    }}
                    onSaved={saved}
                    onReload={() => void refresh()}
                  />
                </OpenRow>
              )}
              {rows.length === 0 && openId !== NEW && (
                <TableRow>
                  <TableCell colSpan={4}>{search.trim() ? 'Nothing found' : 'No announcements yet'}</TableCell>
                </TableRow>
              )}
              {rows.map((row) => {
                const isOpen = row.id === openId;
                const { label, type } = STATUS[row.status];
                const toggle = () => open(isOpen ? null : row.id);
                return (
                  <Fragment key={row.id}>
                    <TableRow className="an-row" isSelected={isOpen} onClick={toggle}>
                      <TableCell className="list-name">
                        <button
                          type="button"
                          className="an-name"
                          data-focus={row.id}
                          aria-expanded={isOpen}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggle();
                          }}
                        >
                          {row.title}
                        </button>
                        {(row.automatic || row.text) && <small>{row.automatic ? 'Automatic' : row.text}</small>}
                        <small className="an-narrow">{row.where}</small>
                        <small className="an-narrow">{when(row, now)}</small>
                      </TableCell>
                      <TableCell className="an-wide">{row.where}</TableCell>
                      <TableCell className="an-wide">{when(row, now)}</TableCell>
                      <TableCell>
                        <Tag size="sm" type={type}>
                          {label}
                        </Tag>
                      </TableCell>
                    </TableRow>
                    {isOpen && <OpenRow>{detailOf(row)}</OpenRow>}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
      <UnsavedChangesDialog guard={guard} />
    </div>
  );
}

function OpenRow({ children }: { children: React.ReactNode }) {
  return (
    <TableRow className="an-open">
      <TableCell colSpan={4}>{children}</TableCell>
    </TableRow>
  );
}

/** Switches a place of the breaks or the events, at once: there is no text to finish first. */
function useSource(setting: AnnouncementSourceSetting | undefined) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: ({ place, on }: { place: Place; on: boolean }) => {
      const { source, ...places } = setting!;
      return updateAnnouncementSource(source, { ...places, [place]: on });
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(
        announcementsQuery().queryKey,
        (before) =>
          before && {
            ...before,
            sources: before.sources.map((other) => (other.source === updated.source ? updated : other)),
          },
      );
    },
    onError: (error) => {
      notify({ kind: 'error', title: 'Not saved', subtitle: errorMessage(error) });
      void queryClient.invalidateQueries({ queryKey: announcementsKey });
    },
  });
}

function SourceFields({
  setting,
  label,
  allowed,
}: {
  setting?: AnnouncementSourceSetting;
  label: string;
  allowed: readonly Place[];
}) {
  const change = useSource(setting);
  if (!setting) return null;
  return (
    <fieldset>
      <legend>Show {label} on</legend>
      {AUTOMATIC_PLACES.map((place) => (
        <Checkbox
          key={place}
          id={`${setting.source}-${place}`}
          labelText={placeLabel(place)}
          checked={setting[place]}
          disabled={change.isPending || !allowed.includes(place)}
          onChange={(_, { checked }) => change.mutate({ place, on: checked })}
        />
      ))}
    </fieldset>
  );
}

function AutomaticPlaces({
  list,
  source,
  title,
  text,
}: {
  list: AnnouncementList;
  source: AnnouncementSourceSetting['source'];
  title: string;
  text: string;
}) {
  const setting = list.sources.find((item) => item.source === source);
  const change = useSource(setting);
  return (
    <Places
      id={`open-${source}`}
      places={AUTOMATIC_PLACES}
      chosen={AUTOMATIC_PLACES.filter((place) => setting?.[place])}
      locked={AUTOMATIC_PLACES.filter((place) => change.isPending || !list.places.includes(place))}
      title={title}
      text={text}
      look={AUTOMATIC_LOOK}
      onToggle={(place, on) => change.mutate({ place, on })}
    />
  );
}

/** An announcement that was started from a template on Signage: it runs on, and stopping it deletes it. */
function SignageDetail({ row, canStop, onStopped }: { row: Row; canStop: boolean; onStopped: () => void }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const stop = useMutation({
    mutationFn: ({ id, version }: NonNullable<Row['signage']>) =>
      stopSignageAnnouncement(id, { expectedVersion: version }),
    onSuccess: onStopped,
    onSettled: () => queryClient.invalidateQueries({ queryKey: signageKeys.all }),
  });
  return (
    <div className="an-fields">
      <h2>{row.title}</h2>
      {row.text && <p>{row.text}</p>}
      <p className="an-quiet">Started on Signage from a template. It can only be stopped.</p>
      {canStop && (
        <div>
          <Button kind="danger--ghost" size="md" onClick={() => setConfirming(true)}>
            Stop now
          </Button>
          <DestructiveActionDialog
            open={confirming}
            title="Stop announcement?"
            fate="permanent"
            confirmLabel="Stop"
            pending={stop.isPending}
            error={stop.isError ? errorMessage(stop.error) : undefined}
            onConfirm={() => row.signage && stop.mutate(row.signage)}
            onClose={() => {
              setConfirming(false);
              stop.reset();
            }}
          >
            <p>“{row.title}” disappears from the screens and from this list.</p>
          </DestructiveActionDialog>
        </div>
      )}
    </div>
  );
}
