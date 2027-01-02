import './styles.scss';
import { useState } from 'react';
import { Button } from '@carbon/react';
import { Add, GroupObjectsNew } from '@carbon/icons-react';
import { useNavigate } from 'react-router-dom';
import { PageShell } from '../../app/PageShell';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { PageSectionTabs } from '../machinelogbook/components/machineParts';
import { DisplaysTab } from './DisplaysTab';
import { NewGroupModal } from './GroupDialogs';
import { NewSceneModal } from './NewContentModals';
import { PairDisplayModal } from './PairDisplayModal';
import { signagePaths } from './paths';
import { ScreensTab } from './ScreensTab';

const SECTIONS = [
  { id: 'displays', label: 'Displays' },
  { id: 'screens', label: 'Screens' },
];

/** `/signage` and `/signage/content`: the devices on the wall, and what they can show. */
export function SignagePage({ tab }: { tab: 'displays' | 'screens' }) {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const canManage = hasPermission(user, PermissionId.signagemanage);
  const canEdit = hasPermission(user, PermissionId.signagecontentmanage);
  const [dialog, setDialog] = useState<'pair' | 'group' | 'scene' | null>(null);
  const close = () => setDialog(null);

  const pairButton = canManage ? (
    <Button renderIcon={Add} onClick={() => setDialog('pair')}>
      Pair display
    </Button>
  ) : undefined;
  const newButton = canEdit ? (
    <Button renderIcon={Add} onClick={() => setDialog('scene')}>
      New screen
    </Button>
  ) : undefined;

  return (
    <PageShell
      title="Signage"
      width="wide"
      tabs={
        <PageSectionTabs
          label="Signage sections"
          sections={SECTIONS}
          selected={tab}
          onChange={(id) =>
            void navigate(id === 'screens' ? signagePaths.content : signagePaths.displays, { replace: true })
          }
        />
      }
      actions={
        tab === 'screens' ? (
          newButton
        ) : canManage ? (
          <>
            <Button kind="tertiary" renderIcon={GroupObjectsNew} onClick={() => setDialog('group')}>
              New group
            </Button>
            {pairButton}
          </>
        ) : undefined
      }
    >
      {tab === 'screens' ? (
        <ScreensTab canEdit={canEdit} newButton={newButton} />
      ) : (
        <DisplaysTab canManage={canManage} pairButton={pairButton} />
      )}
      {dialog === 'pair' && <PairDisplayModal onClose={close} />}
      {dialog === 'group' && <NewGroupModal onClose={close} />}
      {dialog === 'scene' && <NewSceneModal onClose={close} />}
    </PageShell>
  );
}
