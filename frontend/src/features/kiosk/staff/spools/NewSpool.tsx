import { Button, InlineLoading, InlineNotification, Select, SelectItem } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createTerminalStaffSpool } from '../../../../api/generated/kiosk-staff/kiosk-staff';
import type { TerminalStaffMaterial, TerminalStaffPrinter } from '../../../../api/generated/models';
import { AmountPad } from '../AmountPad';
import { kioskSpoolErrorText } from '../errors';
import { MaterialPicker, SelectedMaterial } from '../MaterialPicker';
import { kioskFilamentArticlesQuery, kioskStaffKeys } from '../queries';
import { describeReport, reportedCategory, reportFitsArticle, slotLabel } from './slots';

/** Where New spool was opened: a slot card prefills its slot, its tag and the reported material. */
export interface SpoolPrefill {
  slotId?: string;
  materialType?: string | null;
  /** The slot holds a spool the printer contradicts; the new spool takes its place. */
  replace?: boolean;
}

/** The net weight a new spool starts with: a full package of the article, else a 1 kg spool. */
const defaultNet = (article: TerminalStaffMaterial | null) =>
  String(Math.round(Number(article?.packageSize ?? 0)) || 1000);

/** "AAAA0000…0001" for a long tag, so the select stays readable. */
const shortTag = (key: string) => {
  const value = key.slice(key.indexOf(':') + 1).toUpperCase();
  return value.length > 12 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
};

/**
 * New spool, always mounted at once. Step 1: the filament article (the app's material picker) and the net weight on a
 * number pad side by side. Step 2: the tag the printer detected and the slot; a chosen tag fixes the slot.
 */
export function NewSpool({
  printers,
  prefill,
  onCancel,
  onCreated,
}: {
  printers: TerminalStaffPrinter[];
  prefill: SpoolPrefill;
  onCancel: () => void;
  onCreated: (displayId: string) => void;
}) {
  const queryClient = useQueryClient();
  const catalog = useQuery(kioskFilamentArticlesQuery());
  const [article, setArticle] = useState<TerminalStaffMaterial | null>(null);
  const [netDigits, setNetDigits] = useState('1000');
  const [picking, setPicking] = useState(true);
  const [slotId, setSlotId] = useState(prefill.slotId ?? '');
  const [tagSlotId, setTagSlotId] = useState<string | null>(prefill.slotId ?? null);
  const netG = Number(netDigits) || 0;

  // Empty filament slots of the printers (and the prefilled slot whose spool the new one replaces).
  const slots = printers.flatMap((printer) =>
    printer.slots
      .filter((slot) => (!slot.spool && !slot.ownFilament) || (prefill.replace && slot.id === prefill.slotId))
      .map((slot) => ({ printer, slot, label: `${printer.name} · ${slotLabel(slot)}` })),
  );
  // Tags the printer reads that no spool carries yet and that can belong to the chosen article.
  const tags = slots.filter(
    ({ slot }) => slot.report?.tagged && !slot.report.spool && article && reportFitsArticle(slot.report, article),
  );
  const chosenTag = tags.find(({ slot }) => slot.id === tagSlotId) ?? null;
  const targetSlot = chosenTag ? chosenTag.slot.id : slotId;
  const valid = Boolean(article) && netG > 0 && Boolean(targetSlot);

  const create = useMutation({
    mutationKey: kioskStaffKeys.all,
    mutationFn: (withTag: boolean) => {
      if (!article) throw new Error('No article chosen.');
      return createTerminalStaffSpool({
        materialId: article.id,
        netWeightG: netG,
        slotId: targetSlot,
        withDetectedTag: withTag,
        replace: Boolean(prefill.replace && targetSlot === prefill.slotId),
      });
    },
    onSuccess: async (spool) => {
      await queryClient.invalidateQueries({ queryKey: kioskStaffKeys.printers() });
      onCreated(spool.displayId);
    },
  });

  if (catalog.isPending) return <InlineLoading description="Loading filament…" />;
  if (catalog.isError) {
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title="Filament could not be loaded"
        subtitle={kioskSpoolErrorText(catalog.error)}
      />
    );
  }

  if (picking || !article) {
    return (
      <div className="kiosk-staff-page kiosk-staff-wizard kiosk-spools-new">
        <h1 className="tablet-identify__title">New spool</h1>
        <div className="kiosk-spools-new__grid">
          <div className="kiosk-spools-new__list">
            <MaterialPicker
              catalog={catalog.data}
              allowOwn={false}
              hideUnit
              initialCategory={reportedCategory(prefill.materialType, catalog.data.materialTypes)}
              selectedId={article?.id}
              onPick={(picked) => {
                if (picked.kind !== 'stock') return;
                setArticle(picked.material);
                setNetDigits(defaultNet(picked.material));
              }}
            />
          </div>
          <aside className="kiosk-spools-new__side">
            {article ? (
              <>
                <div>
                  <p className="kiosk-spools-slot__label">{article.materialTypeName}</p>
                  <p className="kiosk-spools-new__name">
                    {article.colorHex && (
                      <span className="mj-swatch" style={{ backgroundColor: article.colorHex }} aria-hidden="true" />
                    )}
                    {article.name}
                  </p>
                </div>
                <AmountPad
                  key={article.id}
                  startsFresh
                  label="Net weight"
                  digits={netDigits}
                  unit="g"
                  decimal={false}
                  helper="Filament on a full spool, without the spool itself."
                  onChange={setNetDigits}
                />
              </>
            ) : (
              <p className="tablet-home__lead kiosk-spools-new__empty">Choose the filament on the left.</p>
            )}
          </aside>
        </div>
        <div className="kiosk-staff-wizard__nav">
          <Button kind="secondary" size="xl" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="xl" renderIcon={ArrowRight} disabled={!article || netG <= 0} onClick={() => setPicking(false)}>
            Next
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="kiosk-staff-page kiosk-staff-wizard">
      <h1 className="tablet-identify__title">New spool</h1>
      <div className="kiosk-staff-form kiosk-spools-new__form">
        <div>
          <p className="cds--label">Filament</p>
          <SelectedMaterial picked={{ kind: 'stock', material: article }} onChange={() => setPicking(true)} />
          <p className="cds--form__helper-text">{netG} g net</p>
        </div>
        <Select
          id="kiosk-spool-tag"
          labelText="Detected tag"
          size="lg"
          value={chosenTag?.slot.id ?? ''}
          onChange={(event) => setTagSlotId(event.target.value || null)}
        >
          <SelectItem value="" text={tags.length ? 'Choose a tag' : 'No tag of this filament detected'} />
          {tags.map(({ slot, label }) =>
            slot.report ? (
              <SelectItem
                key={slot.id}
                value={slot.id}
                text={`${label} · ${describeReport(slot.report).colour} · tag ${shortTag(slot.report.key)}`}
              />
            ) : null,
          )}
        </Select>
        <Select
          id="kiosk-spool-slot"
          labelText="Slot"
          size="lg"
          value={targetSlot}
          disabled={Boolean(chosenTag)}
          helperText={chosenTag ? 'The slot where the printer detected this tag.' : undefined}
          onChange={(event) => setSlotId(event.target.value)}
        >
          <SelectItem value="" text="Choose a slot" />
          {slots.map(({ slot, label }) => (
            <SelectItem key={slot.id} value={slot.id} text={label} />
          ))}
        </Select>
        {create.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Spool not created"
            subtitle={kioskSpoolErrorText(create.error)}
          />
        )}
        <div className="kiosk-spools-new__actions">
          <Button kind="danger" size="xl" disabled={!valid || create.isPending} onClick={() => create.mutate(false)}>
            Save without tag
          </Button>
          <Button size="xl" disabled={!valid || !chosenTag || create.isPending} onClick={() => create.mutate(true)}>
            Save spool
          </Button>
        </div>
      </div>
    </div>
  );
}
