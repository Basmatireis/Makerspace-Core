import { useSearchParams } from 'react-router-dom';
import { ErrorCatalogTable, ErrorCodeSyncCard } from '../machinelogbook/components/ErrorCatalogTab';
import { PageSectionTabs } from '../machinelogbook/components/machineParts';
import { ProcessesTab } from '../machinelogbook/components/ProcessesTab';
import { SettingsPageLayout } from '../settings/SettingsPageLayout';
import '../machinelogbook/styles/machines.scss';

/** Settings › Machine setup: what is set up once for all machines, the processes and the printer error codes. */
export function MachineSetupPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'errors' ? 'errors' : 'processes';
  return (
    <SettingsPageLayout
      page="machines"
      width="wide"
      tabs={
        <PageSectionTabs
          label="Machine setup"
          selected={tab}
          sections={[
            { id: 'processes', label: 'Processes' },
            { id: 'errors', label: 'Printer error codes' },
          ]}
          onChange={(id) => setParams(id === 'errors' ? { tab: id } : {}, { replace: true })}
        />
      }
    >
      {tab === 'processes' ? (
        <ProcessesTab />
      ) : (
        <div className="mj-two-col mj-two-col--catalog">
          <ErrorCatalogTable />
          <div className="mj-stack">
            <ErrorCodeSyncCard />
          </div>
        </div>
      )}
    </SettingsPageLayout>
  );
}
