/* eslint-disable react-refresh/only-export-components -- the steps and the dialogs they open belong together */
import { useState, type FormEvent } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { Button, RadioButton, RadioButtonGroup, SkeletonText } from '@carbon/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  acceptFilamentSpoolReading,
  addFilamentSpoolIdentifier,
  changeFilamentSpoolArticle,
} from '../../../api/generated/filament-spools/filament-spools';
import type { FilamentSpool, Material, MaterialType } from '../../../api/generated/models';
import { mountPrinterSpool, unmountPrinterSpool } from '../../../api/generated/printing/printing';
import { FuzzySelectField } from '../../../app/components/FuzzyComboBox';
import {
  byFit,
  fitOf,
  isLoaded,
  isTaken,
  readingKey,
  trayColor,
  trayName,
  type Reading,
  type SlotRow,
} from '../../machines/filamentModel';
import type { WithArticle } from '../components/ArticleFields';
import { formatGrams } from '../components/inventoryShared';
import { remainingOf, trayIdentifier } from '../components/spoolShared';
import { useNewFilamentArticle } from '../components/useNewFilamentArticle';
import { sameSpool, suggestArticle } from '../detectedSpools';
import { MountCustomerFilamentModal } from '../dialogs/MountCustomerFilamentModal';
import { toneOf } from '../inventory/colour';
import { materialTypesQuery } from '../inventoryQueries';
import { unregisteredSpoolsQuery } from '../queries';
import { useNotify } from '../shared/toasts';
import { useCan } from '../shared/useCan';
import { useSpoolPermissions } from '../shared/useSpoolPermissions';
import { allSpoolsQuery, filamentMaterialsQuery, spoolErrorMessage, useRefreshInventory } from '../spoolData';
import { Compare } from './Compare';
import { FormButtons, FormDialog } from './FormDialog';
import { articleFrom, NewFilamentFields } from './NewFilamentFields';
import { PrintsSoFar, RegisterForm } from './RegisterForm';
import { WeighForm } from './SpoolForms';

/** A slot and how it is called on the page that shows it. */
export type Place = { row: SlotRow; label: string };
type Open = Place & { what: 'change' | 'check' | 'register' | 'weigh' | 'customer' };

/**
 * What can be done with a slot. What needs more than a click opens as a dialog on top of the page; the page has to
 * render `dialog`.
 */
export function useSlotSteps() {
  const can = useCan();
  const allowed = useSpoolPermissions();
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const change = useMutation({
    mutationFn: ({ run }: Place & { run: () => Promise<unknown>; done: string }) => run(),
    onSuccess: (_result, { done, label }) => {
      setOpen(null);
      notify({ kind: 'success', title: done, subtitle: label });
    },
    onError: (error) =>
      notify({
        kind: 'error',
        title: 'Not changed',
        subtitle: spoolErrorMessage(error, 'The slot may have changed. Check it and try again.'),
      }),
    onSettled: refresh,
  });
  const unmount = (place: Place) =>
    change.mutate({
      ...place,
      done: place.row.slot.spoolDisplayId ? `${place.row.slot.spoolDisplayId} unmounted` : 'Unmounted',
      run: () => unmountPrinterSpool(place.row.slot.id),
    });
  const mount = (place: Place, spool: Pick<FilamentSpool, 'id' | 'displayId'>) =>
    change.mutate({
      ...place,
      done: `${spool.displayId} mounted`,
      run: async () => {
        if (isTaken(place.row.slot)) await unmountPrinterSpool(place.row.slot.id);
        return mountPrinterSpool(place.row.slot.id, { spoolId: spool.id });
      },
    });
  const start = (what: Open['what']) => (place: Place) => setOpen({ ...place, what });
  const register = start('register');
  const mayRegister = allowed.move && can('inventory.read');
  const mayMount = allowed.mount && can('inventory.read');

  return {
    pending: change.isPending,
    mayMount,
    mayRegister,
    mayWeigh: allowed.move,
    unmount,
    mount,
    register,
    change: start('change'),
    weigh: start('weigh'),
    customer: start('customer'),
    /** Whether the person may take the step of a reading. */
    may: ({ how }: Reading) =>
      how === 'tag'
        ? mayRegister && allowed.mount
        : how === 'link' || how === 'changed'
          ? allowed.edit
          : how === 'empty'
            ? allowed.mount
            : mayMount,
    /** Takes the step of a reading. */
    run: (place: Place, reading: Reading) => {
      const { spool } = place.row;
      if (reading.how === 'spool' && reading.own) mount(place, reading.own);
      else if (reading.how === 'empty') unmount(place);
      else if (reading.how === 'link' && spool)
        change.mutate({
          ...place,
          done: `Tag linked to ${spool.displayId}`,
          run: () => addFilamentSpoolIdentifier(spool.id, trayIdentifier(reading.tray)!),
        });
      else if (reading.how === 'tag') register(place);
      else setOpen({ ...place, what: reading.how === 'changed' ? 'check' : 'change' });
    },
    dialog: open && (
      <SlotDialog
        open={open}
        pending={change.isPending}
        onMount={(spool) => mount(open, spool)}
        onRegister={mayRegister ? () => register(open) : undefined}
        onClose={close}
      />
    ),
  };
}

function SlotDialog({
  open,
  pending,
  onMount,
  onRegister,
  onClose,
}: {
  open: Open;
  pending: boolean;
  onMount: (spool: FilamentSpool) => void;
  onRegister?: () => void;
  onClose: () => void;
}) {
  const notify = useNotify();
  const refresh = useRefreshInventory();
  const { row, label } = open;
  const { spool } = row;
  switch (open.what) {
    case 'change':
      return (
        <FormDialog heading={isTaken(row.slot) ? 'Change spool' : 'Mount a spool'} label={label} onClose={onClose}>
          <ChangeForm row={row} pending={pending} onMount={onMount} onRegister={onRegister} onClose={onClose} />
        </FormDialog>
      );
    case 'check':
      return spool && isLoaded(row.tray) ? (
        <FormDialog heading="Same tag, other filament" label={`${spool.displayId}, ${label}`} onClose={onClose}>
          <CheckForm spool={spool} row={row} onRegister={onRegister} onClose={onClose} />
        </FormDialog>
      ) : null;
    case 'register':
      return (
        <FormDialog heading="Register spool" label={label} onClose={onClose}>
          <RegisterInSlot row={row} label={label} onClose={onClose} />
        </FormDialog>
      );
    case 'weigh':
      return spool ? (
        <FormDialog heading="Weigh" label={`${spool.displayId}, ${spool.materialName}`} onClose={onClose}>
          <WeighForm spool={spool} onClose={onClose} />
        </FormDialog>
      ) : null;
    case 'customer':
      return (
        <MountCustomerFilamentModal
          slot={row.slot}
          unitName={row.unit.name}
          onClose={onClose}
          onMounted={() => {
            notify({ kind: 'success', title: 'Customer filament mounted', subtitle: label });
            onClose();
            void refresh();
          }}
        />
      );
  }
}

/** Registers what the printer reads in a slot and mounts it there; what was mounted comes out. */
function RegisterInSlot({ row, label, onClose }: Place & { onClose: () => void }) {
  const can = useCan();
  const waiting = useQuery({ ...unregisteredSpoolsQuery(), enabled: can('machine_jobs.read') });
  const [tray] = useState(isLoaded(row.tray) ? row.tray : null);
  if (waiting.isLoading) return <SkeletonText paragraph lineCount={6} />;
  const reported = tray
    ? {
        ...tray,
        productCode: tray.productCode ?? null,
        tagUid: tray.tagUid ?? null,
        trayUuid: tray.trayUuid ?? null,
      }
    : undefined;
  const used =
    reported && trayIdentifier(reported) ? waiting.data?.items.find((item) => sameSpool(reported, item)) : undefined;
  return (
    <>
      {used && <PrintsSoFar used={used} />}
      <RegisterForm
        reported={reported}
        used={used}
        into={{ slotId: row.slot.id, label, taken: isTaken(row.slot), spool: row.spool }}
        onDone={onClose}
        onClose={onClose}
      />
    </>
  );
}

const FEW = 6;

/** Without a tag nobody knows which spool it is: choose it, those that fit what the printer reads first. */
function ChangeForm({
  row,
  pending,
  onMount,
  onRegister,
  onClose,
}: {
  row: SlotRow;
  pending: boolean;
  onMount: (spool: FilamentSpool) => void;
  onRegister?: () => void;
  onClose: () => void;
}) {
  const stored = useQuery(allSpoolsQuery({ consumable: true, mounted: false }));
  const tray = isLoaded(row.tray) ? row.tray : null;
  const [chosen, setChosen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [tried, setTried] = useState(false);
  const sorted = [...(stored.data ?? [])].sort(byFit(tray));
  const best = tray ? sorted.filter((spool) => fitOf(tray, spool) < 2) : [];
  const shown = all ? sorted : (best.length > 0 ? best : sorted).slice(0, FEW);
  const save = (event: FormEvent) => {
    event.preventDefault();
    const spool = sorted.find((item) => item.id === chosen);
    if (spool) onMount(spool);
    else setTried(true);
  };
  const color = tray && trayColor(tray);
  return (
    <form className="inv-book" onSubmit={save}>
      {tray ? (
        <p>
          The printer reads{' '}
          {color && (
            <span className="inv-field inv-field--inline" aria-hidden="true">
              <i className={toneOf(color)} style={{ background: color }} />
            </span>
          )}{' '}
          <b>{trayName(tray)}</b>
          {trayIdentifier(tray) ? '.' : ' without a tag.'} Which spool is it?
        </p>
      ) : (
        <p>Which spool goes into this slot?</p>
      )}
      {stored.isPending && <SkeletonText paragraph lineCount={4} />}
      {stored.isError && <p className="inv-problem">The spools could not be loaded.</p>}
      {stored.isSuccess && sorted.length === 0 && <p className="inv-quiet">Every spool is already mounted.</p>}
      {shown.length > 0 && (
        <ul className="inv-picks">
          {shown.map((spool) => {
            const fit = tray ? fitOf(tray, spool) : null;
            return (
              <li key={spool.id}>
                <button type="button" aria-pressed={chosen === spool.id} onClick={() => setChosen(spool.id)}>
                  <span className="inv-field" aria-hidden="true">
                    <i
                      className={spool.colorHex ? toneOf(spool.colorHex) : undefined}
                      style={{ background: spool.colorHex ?? undefined }}
                    />
                  </span>
                  <span className="inv-double">
                    {spool.materialName}
                    <small>{[spool.displayId, spool.storageLocation].filter(Boolean).join(', ')}</small>
                  </span>
                  <span className="inv-double inv-double--end">
                    {formatGrams(remainingOf(spool))}
                    {fit !== null && <small>{['Fits', 'Other colour', 'Other material'][fit]}</small>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {tried && !chosen && <p className="inv-problem">Choose a spool.</p>}
      <div className="inv-ways">
        {shown.length < sorted.length && (
          <button type="button" className="cds--link" onClick={() => setAll(true)}>
            Show all {sorted.length} spools
          </button>
        )}
        {onRegister && (
          <button type="button" className="cds--link" onClick={onRegister}>
            It is not registered yet
          </button>
        )}
      </div>
      {row.spool && <p className="inv-quiet">{row.spool.displayId} comes out of the printer.</p>}
      <FormButtons>
        <Button kind="secondary" size="md" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="md" disabled={pending}>
          Mount
        </Button>
      </FormButtons>
    </form>
  );
}

type CheckProps = { spool: FilamentSpool; row: SlotRow; onRegister?: () => void; onClose: () => void };

/** The tag is that of the mounted spool, but the printer reads another filament from it. */
function CheckForm(props: CheckProps) {
  const materials = useQuery(filamentMaterialsQuery());
  const types = useQuery(materialTypesQuery());
  if (materials.isError || types.isError)
    return <p className="inv-problem">The filament articles could not be loaded.</p>;
  if (!materials.data || !types.data) return <SkeletonText paragraph lineCount={6} />;
  return <CheckFields {...props} materials={materials.data.filter((item) => item.active)} types={types.data} />;
}

function CheckFields({
  spool: mounted,
  row,
  onRegister,
  onClose,
  materials,
  types,
}: CheckProps & { materials: Material[]; types: readonly MaterialType[] }) {
  const can = useCan();
  const notify = useNotify();
  const refresh = useRefreshInventory();
  // Reading and spool of the moment the dialog opened: they are what the person decides on.
  const [{ spool, tray }] = useState(() => ({ spool: mounted, tray: row.tray! }));
  const [suggestion] = useState(() =>
    suggestArticle(
      {
        ...tray,
        productCode: tray.productCode ?? null,
        tagUid: tray.tagUid ?? null,
        trayUuid: tray.trayUuid ?? null,
      },
      materials,
      types,
    ),
  );
  const mayCorrect = can('inventory.correct') && can('machine_jobs.edit');
  const mayCreate = can('inventory.articles.manage');
  const [what, setWhat] = useState<'article' | 'new' | 'keep'>(mayCorrect ? 'article' : 'keep');
  const [articleId, setArticleId] = useState<string | null>(suggestion.article?.id ?? null);
  const [isNew, setIsNew] = useState(!suggestion.article && mayCreate);
  const [tried, setTried] = useState(false);
  const newArticle = useNewFilamentArticle();
  const form = useForm<WithArticle>({ defaultValues: { article: articleFrom(suggestion) } });
  const same = articleId === spool.materialId;
  const save = useMutation({
    mutationFn: async (article: WithArticle['article'] | null) => {
      if (what === 'keep')
        return acceptFilamentSpoolReading(spool.id, { reading: readingKey(tray), expectedVersion: spool.version });
      const materialId = article ? (await newArticle.ensure(article)).id : articleId!;
      return changeFilamentSpoolArticle(spool.id, { materialId, expectedVersion: spool.version });
    },
    onSuccess: async (saved) => {
      notify(
        what === 'keep'
          ? { kind: 'success', title: `${spool.displayId} stays as it is` }
          : { kind: 'success', title: `Now ${saved.displayId}`, subtitle: `${saved.materialName}. Print a new label.` },
      );
      onClose();
      await refresh();
    },
    onError: () => void refresh(),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (what === 'new') onRegister?.();
    else if (what === 'article' && isNew) void form.handleSubmit(({ article }) => save.mutate(article))();
    else if (what === 'article' && (!articleId || same)) setTried(true);
    else save.mutate(null);
  };
  return (
    <FormProvider {...form}>
      <form className="inv-book" noValidate onSubmit={submit}>
        <Compare
          sides={[
            { caption: 'In the inventory', name: spool.materialName, hex: spool.colorHex },
            { caption: 'Printer reads', name: trayName(tray), hex: trayColor(tray) },
          ]}
        />
        <RadioButtonGroup
          legendText="What is right?"
          name="check"
          orientation="vertical"
          valueSelected={what}
          onChange={(value) => setWhat(value as typeof what)}
        >
          <RadioButton
            id="check-article"
            value="article"
            disabled={!mayCorrect}
            labelText="The printer. The spool has the wrong article in Core"
          />
          <RadioButton
            id="check-new"
            value="new"
            disabled={!onRegister}
            labelText="It is a new spool with the tag of the old one"
          />
          <RadioButton id="check-keep" value="keep" labelText="Core. Leave everything as it is" />
        </RadioButtonGroup>
        {what === 'article' && (
          <>
            {isNew ? (
              <NewFilamentFields suggestion={suggestion} reportedColorHex={tray.colorHex} />
            ) : (
              <FuzzySelectField
                autoAlign
                id="check-to"
                titleText="Right article"
                placeholder="Search filament"
                options={materials.map((item) => ({ id: item.id, label: `${item.name} (${item.displayId})` }))}
                value={articleId}
                invalid={tried && (!articleId || same)}
                invalidText={same ? 'That is the article it has now.' : 'Choose an article.'}
                onChange={setArticleId}
              />
            )}
            {(mayCreate || isNew) && (
              <div className="inv-ways">
                <button
                  type="button"
                  className="cds--link"
                  onClick={() => {
                    setIsNew(!isNew);
                    setTried(false);
                  }}
                >
                  {isNew ? 'We have it already' : 'New article'}
                </button>
              </div>
            )}
            <p className="inv-quiet">
              The {formatGrams(remainingOf(spool))} and the prints of this spool move to the right article, and it gets
              a new label. The jobs get its price, finalized orders stay as they are.
            </p>
          </>
        )}
        {what === 'new' && (
          <p className="inv-quiet">You register the new spool next. {spool.displayId} then comes out without a tag.</p>
        )}
        {what === 'keep' && <p className="inv-quiet">Core does not ask again as long as the printer reads the same.</p>}
        {save.isError && <p className="inv-problem">Not saved. {spoolErrorMessage(save.error)}</p>}
        <FormButtons>
          <Button kind="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="md" disabled={save.isPending}>
            {what === 'new' ? 'Unmount & register' : 'Save'}
          </Button>
        </FormButtons>
      </form>
    </FormProvider>
  );
}
