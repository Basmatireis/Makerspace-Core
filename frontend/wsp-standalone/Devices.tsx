import { useState } from 'react';
import { Button, Checkbox, FilterableMultiSelect, IconButton, Modal, Search, Select, SelectItem, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, TableToolbar, TableToolbarContent, Tag, TextArea, TextInput, Toggle } from '@carbon/react';
import { Add, ArrowDown, ArrowUp, Close, Image } from '@carbon/icons-react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { deviceGaps, type Device, type Lang, type Text } from './model';
import { LangSwitch, LiveTag, Panel, PhotoField, say, SiteFrame, Source, useMaterial } from './parts';
import { useStore } from './store';

const blank: Device = {
  id: '', name: '', area: '', kind: { de: '', en: '' }, summary: { de: '', en: '' }, specs: [], ideas: [], steps: [], ownSteps: true,
  machines: [], process: null, competency: null, onWebsite: false, live: false, home: false, appointment: false, photo: null,
};

export function DevicesPage() {
  const { devices, areas, patchDevice, set, saveDevice } = useStore();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [gapsOnly, setGapsOnly] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const needle = query.trim().toLowerCase();
  const fits = (device: Device) => `${device.name} ${device.machines.join(' ')} ${device.kind.de}`.toLowerCase().includes(needle) && (!gapsOnly || deviceGaps(device).some((gap) => gap !== 'No photo'));
  const groups = [
    ...areas.map((area) => ({ id: area.id, title: area.name.de, rows: devices.filter((device) => device.onWebsite && device.area === area.id) })),
    { id: 'off', title: 'Not on the website', rows: devices.filter((device) => !device.onWebsite) },
  ];
  const move = (device: Device, by: -1 | 1) =>
    set((now) => {
      const rows = now.devices.filter((item) => item.onWebsite && item.area === device.area);
      const other = rows[rows.indexOf(device) + by];
      if (!other) return {};
      const next = [...now.devices];
      const [a, b] = [next.indexOf(device), next.indexOf(other)];
      [next[a], next[b]] = [other, device];
      return { devices: next };
    });
  const open = (device: Device) => void navigate(`/website/devices/${device.id}`);
  return (
    <PageShell title="Devices" width="wide" breadcrumbs={[{ label: 'Website' }]}>
      <TableContainer>
        <TableToolbar aria-label="Devices">
          <TableToolbarContent className="wx-toolbar">
            <Search size="lg" labelText="Search devices" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
            <Button kind={gapsOnly ? 'secondary' : 'ghost'} size="lg" aria-pressed={gapsOnly} onClick={() => setGapsOnly(!gapsOnly)}>Unfinished texts</Button>
            <Button size="lg" renderIcon={Add} onClick={() => setAdding('')}>Add workplace</Button>
          </TableToolbarContent>
        </TableToolbar>
        <Table aria-label="Devices" size="xl" className="wx-devices">
          <TableHead>
            <TableRow>
              <TableHeader>Device</TableHeader>
              <TableHeader className="wx-wide">State shown</TableHeader>
              <TableHeader>Home page</TableHeader>
              <TableHeader>Website</TableHeader>
              <TableHeader className="wx-wide"><span className="cds--visually-hidden">Order</span></TableHeader>
            </TableRow>
          </TableHead>
          {groups.map((group) => {
            const rows = group.rows.filter(fits);
            if (!rows.length) return null;
            return (
              <TableBody key={group.id}>
                <TableRow className="wx-group"><TableCell colSpan={5}>{group.title}</TableCell></TableRow>
                {rows.map((device) => {
                  const gaps = deviceGaps(device).filter((gap) => gap !== 'No photo');
                  const same = device.machines.length === 1 && device.machines[0] === device.name;
                  return (
                    <TableRow key={device.id} className="wx-row" onClick={() => open(device)}>
                      <TableCell>
                        <span className="wx-title">
                          <span className="wx-thumb">{device.photo ? <img src={device.photo} alt="" /> : <Image size={16} />}</span>
                          <span>
                            <button type="button" className="wx-name" onClick={(event) => { event.stopPropagation(); open(device); }}>{device.name}</button>
                            {device.isNew && <Tag size="sm" type="purple">New in Machines</Tag>}
                            {gaps.map((gap) => <Tag key={gap} size="sm" type="warm-gray">{gap}</Tag>)}
                            <small>{[device.kind.de, same || !device.machines.length ? null : device.machines.join(', ')].filter(Boolean).join(' · ') || device.process}</small>
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="wx-wide"><LiveTag device={device} /></TableCell>
                      <TableCell onClick={(event: React.MouseEvent) => event.stopPropagation()}>
                        {device.machines.length > 0 && <Checkbox id={`home-${device.id}`} hideLabel labelText={`${device.name} on the home page`} checked={device.home && device.onWebsite} disabled={!device.onWebsite} onChange={(_, { checked }) => patchDevice(device.id, { home: checked })} />}
                      </TableCell>
                      <TableCell onClick={(event: React.MouseEvent) => event.stopPropagation()}>
                        <Toggle id={`on-${device.id}`} size="sm" hideLabel labelText={`${device.name} on the website`} toggled={device.onWebsite} onToggle={(onWebsite) => (onWebsite && (!device.area || !device.summary.de) ? open(device) : patchDevice(device.id, { onWebsite }))} />
                      </TableCell>
                      <TableCell className="wx-wide" onClick={(event: React.MouseEvent) => event.stopPropagation()}>
                        {device.onWebsite && !needle && !gapsOnly && (
                          <span className="wx-order">
                            <IconButton label="Up" kind="ghost" size="sm" disabled={group.rows[0] === device} onClick={() => move(device, -1)}><ArrowUp /></IconButton>
                            <IconButton label="Down" kind="ghost" size="sm" disabled={group.rows.at(-1) === device} onClick={() => move(device, 1)}><ArrowDown /></IconButton>
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            );
          })}
        </Table>
      </TableContainer>
      {adding !== null && (
        <Modal open size="xs" modalHeading="Add workplace" primaryButtonText="Add" secondaryButtonText="Cancel" primaryButtonDisabled={!adding.trim()} onRequestClose={() => setAdding(null)}
          onRequestSubmit={() => { const id = `w${Date.now()}`; saveDevice({ ...blank, id, name: adding.trim() }); void navigate(`/website/devices/${id}`); }}>
          <TextInput id="workplace-name" data-modal-primary-focus labelText="Name" helperText="For places without a machine, such as a workbench. Machines are listed by themselves." value={adding} onChange={(event) => setAdding(event.target.value)} />
        </Modal>
      )}
    </PageShell>
  );
}

export function DevicePage() {
  const { id } = useParams();
  const { devices } = useStore();
  const device = devices.find((item) => item.id === id);
  if (!device) return null;
  return <DeviceEditor key={device.id} loaded={device} />;
}

/** Edits a device. On its own page, or as the tab "Website" of the machine. */
export function DeviceEditor({ loaded, embedded = false }: { loaded: Device; embedded?: boolean }) {
  const { devices, areas, saveDevice } = useStore();
  const notify = useNotify();
  const [device, setDevice] = useState(loaded);
  const [lang, setLang] = useState<Lang>('de');
  const [linking, setLinking] = useState(false);
  const dirty = device !== loaded;
  const patch = (value: Partial<Device>) => setDevice((now) => ({ ...now, ...value }));
  const put = (value: Text, input: string): Text => ({ ...value, [lang]: input });
  const german = (value: Text, fallback = '') => (lang === 'en' ? value.de : fallback);
  const save = () => {
    saveDevice({ ...device, isNew: false });
    notify({ kind: 'success', title: 'Saved', subtitle: device.onWebsite ? 'The website shows it at once.' : undefined });
  };
  const twins = devices.filter((item) => item.process && item.process === device.process && !item.ownSteps && item.id !== device.id);
  const taken = new Set(devices.filter((item) => item.id !== device.id).flatMap((item) => item.machines));
  const free = [...new Set([...devices.flatMap((item) => item.machines), ...device.machines])].filter((name) => !taken.has(name)).map((name) => ({ id: name }));
  const buttons = <Button disabled={(!dirty && !device.isNew) || !device.name.trim() || (device.onWebsite && !device.area)} onClick={save}>Save</Button>;

  const form = (
    <div className="wx-editor">
      <div className="wx-stack">
        <Panel title="Text" action={<LangSwitch lang={lang} onChange={setLang} missing={lang === 'de' && deviceGaps(device).includes('English missing')} />}>
          <div className="wx-two">
            <TextInput id="d-name" labelText="Name on the website" value={device.name} onChange={(event) => patch({ name: event.target.value })} />
            <TextInput id="d-kind" labelText="What it is" placeholder={german(device.kind, 'z. B. 3D-Drucker')} value={device.kind[lang]} onChange={(event) => patch({ kind: put(device.kind, event.target.value) })} />
          </div>
          <TextArea id="d-summary" labelText="Description" rows={3} placeholder={german(device.summary)} value={device.summary[lang]} onChange={(event) => patch({ summary: put(device.summary, event.target.value) })} />
          <div>
            <p className="cds--label">Technical data</p>
            {device.specs.map((spec, index) => {
              const change = (key: 'label' | 'value') => (event: { target: { value: string } }) =>
                patch({ specs: device.specs.map((item, at) => (at === index ? { ...item, [key]: put(item[key], event.target.value) } : item)) });
              return (
                <div key={index} className="wx-spec">
                  <TextInput id={`s-l-${index}`} hideLabel labelText="Property" placeholder={german(spec.label, 'Eigenschaft')} value={spec.label[lang]} onChange={change('label')} />
                  <TextInput id={`s-v-${index}`} hideLabel labelText="Value" placeholder={german(spec.value, 'Wert')} value={spec.value[lang]} onChange={change('value')} />
                  <IconButton label="Remove" kind="ghost" size="md" onClick={() => patch({ specs: device.specs.filter((_, at) => at !== index) })}><Close /></IconButton>
                </div>
              );
            })}
            <Button kind="ghost" size="sm" renderIcon={Add} onClick={() => patch({ specs: [...device.specs, { label: { de: '', en: '' }, value: { de: '', en: '' } }] })}>Add line</Button>
          </div>
          <TextArea
            id="d-ideas" labelText="What you can make" helperText="One idea per line" rows={4}
            placeholder={lang === 'en' ? device.ideas.map((idea) => idea.de).join('\n') : ''}
            value={device.ideas.map((idea) => idea[lang]).join('\n')}
            onChange={(event) => {
              const lines = event.target.value.split('\n');
              patch({ ideas: Array.from({ length: lang === 'de' ? lines.length : Math.max(lines.length, device.ideas.length) }, (_, at) => ({ ...(device.ideas[at] ?? { de: '', en: '' }), [lang]: lines[at] ?? '' })).filter((idea, at, all) => idea.de || idea.en || at < all.length) });
            }}
          />
          <div>
            <TextArea
              id="d-steps" labelText="How it works" rows={4}
              helperText={device.ownSteps || !device.process ? 'One step per line' : `One step per line. The same for ${[device, ...twins.filter((item) => item.onWebsite)].map((item) => item.name).join(', ')}.`}
              placeholder={lang === 'en' ? device.steps.map((step) => step.de).join('\n') : ''}
              value={device.steps.map((step) => step[lang]).join('\n')}
              onChange={(event) => {
                const lines = event.target.value.split('\n');
                patch({ steps: Array.from({ length: lang === 'de' ? lines.length : Math.max(lines.length, device.steps.length) }, (_, at) => ({ ...(device.steps[at] ?? { de: '', en: '' }), [lang]: lines[at] ?? '' })) });
              }}
            />
            {device.process && (twins.length > 0 || !device.ownSteps) && <Checkbox id="d-own" labelText="Different steps for this device" checked={device.ownSteps} onChange={(_, { checked }) => patch({ ownSteps: checked, ...(!checked && twins[0] ? { steps: twins[0].steps } : {}) })} />}
          </div>
          <PhotoField value={device.photo} label="Add a photo" onChange={(photo) => patch({ photo })} />
        </Panel>
      </div>
      <aside className="wx-stack">
        <Panel>
          <Toggle id="d-on" labelText="On the website" labelA="No" labelB="Yes" toggled={device.onWebsite} onToggle={(onWebsite) => patch({ onWebsite })} />
          <Select id="d-area" labelText="Area" value={device.area} invalid={device.onWebsite && !device.area} invalidText="Choose an area" onChange={(event) => patch({ area: event.target.value })}>
            <SelectItem value="" text="Choose" />
            {areas.map((area) => <SelectItem key={area.id} value={area.id} text={area.name.de} />)}
          </Select>
          <fieldset className="wx-checks">
            {device.machines.length > 0 && <Checkbox id="d-live" labelText="Show state and progress" checked={device.live} disabled={device.appointment} onChange={(_, { checked }) => patch({ live: checked })} />}
            {device.machines.length > 0 && <Checkbox id="d-home" labelText="On the home page" checked={device.home} onChange={(_, { checked }) => patch({ home: checked })} />}
            <Checkbox id="d-appointment" labelText="By appointment only" checked={device.appointment} onChange={(_, { checked }) => patch({ appointment: checked, ...(checked ? { live: false } : {}) })} />
          </fieldset>
        </Panel>
        <DevicePreview device={device} lang={lang} />
        {device.machines.length > 0 && <FromWorkshop device={device} onLink={() => setLinking(true)} />}
      </aside>
      {linking && (
        <Modal open size="xs" passiveModal modalHeading="Machines of this device" onRequestClose={() => setLinking(false)}>
          <p className="wx-gap">Machines of the same model share one page on the website.</p>
          <FilterableMultiSelect id="d-machines" titleText="Machines" items={free} itemToString={(item) => item?.id ?? ''} initialSelectedItems={free.filter((item) => device.machines.includes(item.id))} onChange={({ selectedItems }) => patch({ machines: (selectedItems ?? []).map((item) => item.id) })} />
        </Modal>
      )}
    </div>
  );
  if (embedded) return <div className="wx-stack"><div className="wx-right">{buttons}</div>{form}</div>;
  return (
    <PageShell title={loaded.name} width="wide" breadcrumbs={[{ label: 'Website' }, { label: 'Devices', to: '/website/devices' }]} actions={buttons}>
      {form}
    </PageShell>
  );
}

function FromWorkshop({ device, onLink }: { device: Device; onLink: () => void }) {
  const material = useMaterial().forProcess(device.process);
  return (
    <Panel title="Comes by itself">
      <dl className="wx-facts">
        <dt>Machines</dt>
        <dd>
          {device.machines.join(', ')}
          <Button kind="ghost" size="sm" onClick={onLink}>Change</Button>
        </dd>
        <dt>State</dt>
        <dd><LiveTag device={device} /></dd>
        {material && (
          <>
            <dt>Material in stock</dt>
            <dd>{material.types.map((type) => type.de).join(', ')} <Source to="/website/material">Material</Source></dd>
          </>
        )}
        {device.competency && (
          <>
            <dt>Open Days</dt>
            <dd>Days with {device.competency}</dd>
          </>
        )}
      </dl>
    </Panel>
  );
}

function DevicePreview({ device, lang }: { device: Device; lang: Lang }) {
  const material = useMaterial().forProcess(device.process);
  const word = (de: string, en: string) => (lang === 'en' ? en : de);
  return (
    <SiteFrame path={`/geraete/${device.id}`}>
      <div className="site-device">
        {device.photo && <img className="site-device__photo" src={device.photo} alt="" />}
        <p className="site-path">{say(device.kind, lang) || '…'}</p>
        <h3 className="site-h1">{device.name || '…'}</h3>
        {device.appointment ? <span className="site-tag">{word('Mit Termin', 'By appointment')}</span> : device.live && device.machines.length > 0 && <span className="site-tag">{device.machines.length > 1 ? word(`${device.machines.length} von ${device.machines.length} frei`, `${device.machines.length} of ${device.machines.length} free`) : word('Frei', 'Free')}</span>}
        <p className="site-lead">{say(device.summary, lang) || word('Noch keine Beschreibung', 'No description yet')}</p>
        <dl>
          {device.specs.filter((spec) => spec.label.de || spec.value.de).map((spec, index) => (
            <div key={index}><dt>{say(spec.label, lang)}</dt><dd>{say(spec.value, lang)}</dd></div>
          ))}
          {material && <div><dt>{word('Material da', 'In stock')}</dt><dd>{material.types.map((type) => type[lang]).join(', ')}</dd></div>}
        </dl>
        {device.ideas.some((idea) => idea.de) && (
          <ul className="site-ideas">{device.ideas.filter((idea) => idea.de).map((idea, index) => <li key={index}>{say(idea, lang)}</li>)}</ul>
        )}
        {device.steps.some((step) => step.de) && <ol className="site-steps">{device.steps.filter((step) => step.de).map((step, index) => <li key={index}>{say(step, lang)}</li>)}</ol>}
      </div>
    </SiteFrame>
  );
}
