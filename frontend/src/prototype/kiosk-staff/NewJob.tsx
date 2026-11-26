import { Button, ComboBox, Dropdown, MultiSelect, Stack, TextArea, TextInput } from '@carbon/react';
import { useState } from 'react';
import { processes, type Person } from './mockData';
import { useProto } from './protoState';
import { BackToMenu } from './StaffMenu';
import { WhoStep } from './StaffAccess';
import type { Nav } from './screens';

export function NewJob({ nav }: { nav: Nav }) {
  const { people, runs, createJob } = useProto();
  const [customer, setCustomer] = useState<Person | null>(null);
  const [title, setTitle] = useState('');
  const [process, setProcess] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [runIds, setRunIds] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const valid = customer && title.trim() && process;

  if (confirming && customer) {
    return (
      <WhoStep
        title="Who is creating this job?"
        summary={`“${title.trim()}” for ${customer.name} · ${process ?? ''}`}
        actionLabel="Create job"
        onBack={() => setConfirming(false)}
        onConfirm={() => {
          createJob(runIds);
          nav.go({
            kind: 'done',
            title: 'Job created',
            text: `Job created for ${customer.name}. Jobs are not listed on this tablet.`,
            primary: { label: 'New job', screen: { kind: 'new-job' } },
            secondary: { label: 'Back to staff menu', screen: { kind: 'staff-menu' } },
          });
        }}
      />
    );
  }

  return (
    <div className="proto-page">
      <BackToMenu nav={nav} />
      <h1 className="tablet-identify__title">New job</h1>
      <Stack gap={5} className="proto-form">
        <ComboBox
          id="job-customer"
          titleText="Customer"
          helperText="Only people who are here"
          placeholder="Search by name"
          size="lg"
          items={people}
          itemToString={(item) => item?.name ?? ''}
          selectedItem={customer}
          onChange={({ selectedItem }) => setCustomer(selectedItem ?? null)}
        />
        <TextInput
          id="job-title"
          size="lg"
          labelText="Title"
          autoComplete="off"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Dropdown
          id="job-process"
          titleText="Process / machine"
          label="Choose a process"
          size="lg"
          items={processes}
          itemToString={(item) => item ?? ''}
          selectedItem={process}
          onChange={({ selectedItem }) => setProcess(selectedItem ?? null)}
        />
        <TextArea id="job-notes" labelText="Notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <MultiSelect
          id="job-runs"
          titleText="Add unassigned run (optional)"
          label={runIds.length ? `${runIds.length} selected` : 'Choose runs'}
          helperText="Runs nobody has claimed yet"
          size="lg"
          items={runs}
          itemToString={(item) => (item ? `${item.file} · ${item.machine}` : '')}
          onChange={({ selectedItems }) => setRunIds((selectedItems ?? []).map((run) => run.id))}
        />
        <Button size="xl" disabled={!valid} onClick={() => setConfirming(true)}>
          Next
        </Button>
      </Stack>
    </div>
  );
}
