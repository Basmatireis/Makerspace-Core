import { Button, Checkbox, ContentSwitcher, NumberInput, Select, SelectItem, Stack, Switch } from '@carbon/react';
import { useState } from 'react';
import { catalog, filamentArticles, type Article } from './mockData';
import { MaterialPicker, SelectedMaterial } from './MaterialPicker';
import { useProto } from './protoState';
import type { Nav, SpoolPrefill } from './screens';

type TagMode = 'detected' | 'scan' | 'none';
const modes: TagMode[] = ['detected', 'scan', 'none'];

export function NewSpool({ nav, prefill }: { nav: Nav; prefill?: SpoolPrefill }) {
  const { tags, machines, createSpool } = useProto();
  const initialTag = tags.find((tag) => tag.id === prefill?.tagId) ?? null;
  const [article, setArticle] = useState<Article | null>(
    filamentArticles.find((item) => item.id === prefill?.articleId) ?? null,
  );
  const catalogItem = catalog.find((item) => item.id === article?.id);
  const [netG, setNetG] = useState(article?.defaultNetG ?? 1000);
  const [mode, setMode] = useState<TagMode>(initialTag ? 'detected' : 'scan');
  const [detectedId, setDetectedId] = useState<string | null>(initialTag?.id ?? null);
  const [scanned, setScanned] = useState(false);
  const [mountNow, setMountNow] = useState(Boolean(prefill?.mountAt));
  const [slot, setSlot] = useState(prefill?.mountAt ?? '');

  const slots = machines.flatMap((machine) =>
    machine.slots
      .filter((item) => !item.spoolId)
      .map((item) => ({ value: `${machine.id}:${item.id}`, label: `${machine.name} · ${item.label}` })),
  );
  const unlinked = tags.filter((tag) => !tag.spoolId);
  const tagReady = mode === 'none' || (mode === 'scan' && scanned) || (mode === 'detected' && detectedId);
  const valid = article && netG > 0 && tagReady && (!mountNow || slot);

  function save() {
    if (!article) return;
    const id = createSpool({
      articleId: article.id,
      netG,
      tagId: mode === 'detected' ? detectedId : null,
      mountAt: mountNow ? slot : null,
    });
    nav.go({
      kind: 'done',
      title: 'Spool created',
      text: `Spool ${id} created${mode === 'none' ? '' : ' and tagged'}.`,
      primary: { label: 'Machines & spools', screen: { kind: 'machines' } },
      secondary: { label: 'New spool', screen: { kind: 'new-spool' } },
    });
  }

  return (
    <div className="proto-page">
      <h1 className="tablet-identify__title">New spool</h1>
      <Stack gap={5} className="proto-form proto-form--wide">
        {catalogItem ? (
          <div>
            <p className="cds--label">Article from inventory</p>
            <SelectedMaterial picked={{ kind: 'stock', item: catalogItem }} onChange={() => setArticle(null)} />
          </div>
        ) : (
          <MaterialPicker
            process="3D printing"
            allowOwn={false}
            onPick={(picked) => {
              if (picked.kind !== 'stock') return;
              const next = filamentArticles.find((item) => item.id === picked.item.id) ?? null;
              setArticle(next);
              if (next) setNetG(next.defaultNetG);
            }}
          />
        )}
        {/* The rest of the form appears once an article is chosen, so the picker has the screen to itself. */}
        {catalogItem && (
          <>
            <NumberInput
              id="spool-net"
              label="Net weight (g)"
              size="lg"
              min={1}
              max={10000}
              step={50}
              value={netG}
              allowEmpty
              onChange={(_event, state) => setNetG(Number(state.value) || 0)}
            />
            <div>
              <p className="cds--label">Tag</p>
              <ContentSwitcher
                size="lg"
                selectedIndex={modes.indexOf(mode)}
                onChange={({ index }) => setMode(modes[index ?? 0] ?? 'none')}
              >
                <Switch name="detected" text="Detected tag" disabled={unlinked.length === 0} />
                <Switch name="scan" text="Scan NFC or QR" />
                <Switch name="none" text="No tag" />
              </ContentSwitcher>
            </div>
            {mode === 'detected' && (
              <Select
                id="spool-detected"
                labelText="Detected tag"
                size="lg"
                value={detectedId ?? ''}
                onChange={(event) => {
                  const tag = tags.find((item) => item.id === event.target.value);
                  setDetectedId(tag?.id ?? null);
                  if (tag) {
                    setArticle(filamentArticles.find((item) => item.id === tag.articleId) ?? article);
                    setSlot(`${tag.machineId}:${tag.slotId}`);
                  }
                }}
              >
                <SelectItem value="" text="Choose a tag" />
                {unlinked.map((tag) => (
                  <SelectItem key={tag.id} value={tag.id} text={`${tag.description} · tag ${tag.tag}`} />
                ))}
              </Select>
            )}
            {mode === 'scan' && (
              <div className="proto-scan">
                <p>{scanned ? 'Tag read: 9C42…E07D' : "Hold the spool's NFC tag to the reader"}</p>
                {!scanned && (
                  <Button kind="tertiary" size="lg" onClick={() => setScanned(true)}>
                    Simulate scan
                  </Button>
                )}
              </div>
            )}
            <Checkbox
              id="spool-mount"
              labelText="Mount right away"
              checked={mountNow}
              onChange={(_event, { checked }) => setMountNow(checked)}
            />
            {mountNow && (
              <Select id="spool-slot" labelText="Slot" size="lg" value={slot} onChange={(e) => setSlot(e.target.value)}>
                <SelectItem value="" text="Choose a slot" />
                {slots.map((item) => (
                  <SelectItem key={item.value} value={item.value} text={item.label} />
                ))}
              </Select>
            )}
            <Button size="xl" disabled={!valid} onClick={save}>
              Save spool
            </Button>
          </>
        )}
      </Stack>
    </div>
  );
}
