import { useState } from 'react';
import { Button, TextInput } from '@carbon/react';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { Panel } from './parts';

export function SettingsPage() {
  const notify = useNotify();
  const [address, setAddress] = useState('https://makerspace.htugraz.at');
  return (
    <PageShell title="Website" width="wide" breadcrumbs={[{ label: 'Settings' }, { label: 'Website' }]}>
      <div className="wx-settings">
        <Panel title="Connection">
          <TextInput id="w-address" labelText="Address" helperText="Sign-in links in emails lead only here" value={address} onChange={(event) => setAddress(event.target.value)} />
          <div className="wx-between"><span>Key<small>Made on 24 Dec 2026</small></span><Button size="md" kind="tertiary" onClick={() => notify({ kind: 'info', title: 'A new key would be shown once here' })}>Replace key</Button></div>
        </Panel>
      </div>
    </PageShell>
  );
}
