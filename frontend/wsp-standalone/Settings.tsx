import { useState } from 'react';
import { Button, Checkbox, IconButton, TextInput } from '@carbon/react';
import { Add, ArrowDown, ArrowUp } from '@carbon/icons-react';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { COMPETENCIES, POST_COLORS } from './model';
import { Panel, Source } from './parts';
import { useStore } from './store';

export function SettingsPage() {
  const { areas, devices, competencies, set } = useStore();
  const notify = useNotify();
  const [address, setAddress] = useState('https://makerspace.htugraz.at');
  const move = (index: number, by: number) => set((now) => {
    const next = [...now.areas];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    return { areas: next };
  });
  return (
    <PageShell title="Website" width="wide" breadcrumbs={[{ label: 'Settings' }, { label: 'Website' }]}>
      <div className="wx-settings">
        <Panel title="Connection">
          <TextInput id="w-address" labelText="Address" helperText="Sign-in links in emails lead only here" value={address} onChange={(event) => setAddress(event.target.value)} />
          <div className="wx-between"><span>Key<small>Made on 24 Dec 2026</small></span><Button size="md" kind="tertiary" onClick={() => notify({ kind: 'info', title: 'A new key would be shown once here' })}>Replace key</Button></div>
        </Panel>
        <Panel title="Contact">
          <TextInput id="w-mail" labelText="Email" defaultValue="makerspace@htugraz.at" />
          <TextInput id="w-phone" labelText="Phone" defaultValue="0316 873 5124" />
          <TextInput id="w-place" labelText="Place" defaultValue="Inffeldgasse 11, Erdgeschoß, Raum FSEG050" />
        </Panel>
        <Panel title="Areas of the devices">
          {areas.map((area, index) => (
            <div key={area.id} className="wx-area">
              <TextInput id={`ar-de-${area.id}`} hideLabel={index > 0} labelText="German" value={area.name.de} onChange={(event) => set((now) => ({ areas: now.areas.map((item) => (item.id === area.id ? { ...item, name: { ...item.name, de: event.target.value } } : item)) }))} />
              <TextInput id={`ar-en-${area.id}`} hideLabel={index > 0} labelText="English" value={area.name.en} onChange={(event) => set((now) => ({ areas: now.areas.map((item) => (item.id === area.id ? { ...item, name: { ...item.name, en: event.target.value } } : item)) }))} />
              <span className="wx-quiet">{devices.filter((device) => device.area === area.id).length}</span>
              <IconButton label="Up" kind="ghost" size="md" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></IconButton>
              <IconButton label="Down" kind="ghost" size="md" disabled={index === areas.length - 1} onClick={() => move(index, 1)}><ArrowDown /></IconButton>
            </div>
          ))}
          <div><Button kind="ghost" size="sm" renderIcon={Add} onClick={() => set((now) => ({ areas: [...now.areas, { id: `area${Date.now()}`, name: { de: '', en: '' } }] }))}>Add area</Button></div>
        </Panel>
        <Panel title="Competencies in the calendar" action={<Source>From Trainings &amp; competencies</Source>}>
          <fieldset className="wx-checks wx-checks--two">
            {COMPETENCIES.map((name) => (
              <Checkbox key={name} id={`comp-${name}`} labelText={name} checked={competencies.includes(name)} onChange={(_, { checked }) => set((now) => ({ competencies: checked ? [...now.competencies, name] : now.competencies.filter((item) => item !== name) }))} />
            ))}
          </fieldset>
        </Panel>
        <Panel title="Colours for posts">
          <div className="wx-swatches">{POST_COLORS.map((color) => <span key={color.hex} style={{ background: color.hex }} title={color.name} />)}</div>
        </Panel>
      </div>
    </PageShell>
  );
}
