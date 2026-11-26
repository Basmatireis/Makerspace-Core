import { Button, Select, SelectItem, Stack } from '@carbon/react';
import { useState } from 'react';
import { catalog, filamentArticles, type Article } from './mockData';
import { AmountPad } from './AmountPad';
import { MaterialPicker, SelectedMaterial } from './MaterialPicker';
import { useProto } from './protoState';
import type { Nav, SpoolPrefill } from './screens';

export function NewSpool({ nav, prefill }: { nav: Nav; prefill?: SpoolPrefill }) {
  const { tags, machines, createSpool } = useProto();
  const initialTag = tags.find((tag) => tag.id === prefill?.tagId) ?? null;
  const [article, setArticle] = useState<Article | null>(
    filamentArticles.find((item) => item.id === prefill?.articleId) ?? null,
  );
  const catalogItem = catalog.find((item) => item.id === article?.id);
  const [netDigits, setNetDigits] = useState(String(article?.defaultNetG ?? 1000));
  const netG = Number(netDigits) || 0;
  // Step 1 picks the article and its net weight side by side; step 2 the tag and the slot.
  const [picking, setPicking] = useState(true);
  const [detectedId, setDetectedId] = useState<string | null>(initialTag?.id ?? null);
  const [slot, setSlot] = useState(prefill?.mountAt ?? '');

  // Only empty filament slots of 3D printers.
  const slots = machines
    .filter((machine) => machine.kind === 'printer')
    .flatMap((machine) =>
      machine.slots
        .filter((item) => !item.spoolId)
        .map((item) => ({ value: `${machine.id}:${item.id}`, label: `${machine.name} · ${item.label}` })),
    );
  // Only tags the printer read from this article's filament (or that carry no article), not yet on a spool and in an
  // empty slot. A chosen tag fixes the slot: the spool is where the tag was detected.
  const unlinked = tags.filter(
    (tag) =>
      tag.tag !== null &&
      !tag.spoolId &&
      (!tag.articleId || tag.articleId === article?.id) &&
      slots.some((item) => item.value === `${tag.machineId}:${tag.slotId}`),
  );
  const chosenTag = unlinked.find((tag) => tag.id === detectedId) ?? null;
  // A new spool is always mounted; the tag is the one the printer detected, unless saved without one.
  const valid = Boolean(article) && netG > 0 && Boolean(slot);

  function save(withTag: boolean) {
    if (!article) return;
    const id = createSpool({
      articleId: article.id,
      netG,
      tagId: withTag ? (chosenTag?.id ?? null) : null,
      mountAt: slot,
    });
    nav.go({
      kind: 'done',
      title: 'Spool created',
      text: `Spool ${id} created and mounted${withTag ? ' with its tag' : ' without a tag'}.`,
      primary: { label: 'Machines & spools', screen: { kind: 'machines' } },
      secondary: { label: 'New spool', screen: { kind: 'new-spool' } },
    });
  }

  if (picking || !catalogItem) {
    return (
      <div className="proto-page proto-wizard proto-spoolpick">
        <h1 className="tablet-identify__title">New spool</h1>
        <div className="proto-spoolpick__grid">
          <div className="proto-spoolpick__list">
            <MaterialPicker
              process="3D printing"
              allowOwn={false}
              hideUnit
              initialCategory={prefill?.material ?? null}
              selectedId={article?.id}
              onPick={(picked) => {
                if (picked.kind !== 'stock') return;
                const next = filamentArticles.find((item) => item.id === picked.item.id) ?? null;
                setArticle(next);
                if (next) setNetDigits(String(next.defaultNetG));
              }}
            />
          </div>
          <aside className="proto-spoolpick__side">
            {catalogItem ? (
              <>
                <div>
                  <p className="proto-slotcard__label">{catalogItem.category}</p>
                  <p className="proto-pricelookup__name">
                    {catalogItem.hex && (
                      <span className="mj-swatch" style={{ backgroundColor: catalogItem.hex }} aria-hidden="true" />
                    )}
                    {catalogItem.name}
                  </p>
                </div>
                <AmountPad
                  key={catalogItem.id}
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
              <p className="tablet-home__lead proto-pricelookup__empty">Choose the filament on the left.</p>
            )}
          </aside>
        </div>
        <div className="proto-wizard__nav">
          <span />
          <Button size="xl" disabled={!catalogItem || netG <= 0} onClick={() => setPicking(false)}>
            Next
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="proto-page">
      <h1 className="tablet-identify__title">New spool</h1>
      <Stack gap={5} className="proto-form proto-form--wide">
        <div>
          <p className="cds--label">Filament</p>
          <SelectedMaterial picked={{ kind: 'stock', item: catalogItem }} onChange={() => setPicking(true)} />
          <p className="cds--form__helper-text">{netG} g net</p>
        </div>
        {
          <Select
            id="spool-detected"
            labelText="Detected tag"
            size="lg"
            value={detectedId ?? ''}
            onChange={(event) => {
              const tag = unlinked.find((item) => item.id === event.target.value);
              setDetectedId(tag?.id ?? null);
              if (tag) setSlot(`${tag.machineId}:${tag.slotId}`);
            }}
          >
            <SelectItem value="" text={unlinked.length ? 'Choose a tag' : 'No tag of this filament detected'} />
            {unlinked.map((tag) => (
              <SelectItem key={tag.id} value={tag.id} text={`${tag.description} · tag ${tag.tag}`} />
            ))}
          </Select>
        }
        {
          <Select
            id="spool-slot"
            labelText="Slot"
            size="lg"
            value={slot}
            disabled={Boolean(chosenTag)}
            helperText={chosenTag ? 'The slot where the printer detected this tag.' : undefined}
            onChange={(e) => setSlot(e.target.value)}
          >
            <SelectItem value="" text="Choose a slot" />
            {slots.map((item) => (
              <SelectItem key={item.value} value={item.value} text={item.label} />
            ))}
          </Select>
        }
        <div className="proto-spool__actions">
          <Button kind="danger" size="xl" disabled={!valid} onClick={() => save(false)}>
            Save without tag
          </Button>
          <Button size="xl" disabled={!valid || !chosenTag} onClick={() => save(true)}>
            Save spool
          </Button>
        </div>
      </Stack>
    </div>
  );
}
