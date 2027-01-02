import type { WorkingGroupProject } from '../../api/generated/models';
import {
  declineWorkingGroupProject,
  deleteWorkingGroupProject,
  returnWorkingGroupProject,
  stopWorkingGroupProject,
} from '../../api/generated/working-groups/working-groups';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { ReasonDialog } from './DialogShell';
import { CloseProjectDialog, ProjectBudgetDialog, ProjectDialog } from './ProjectDialogs';
import { AdvanceDialog } from './ProjectItemDialogs';
import { taskErrorText, useWgMutation } from './useWgMutation';

export type ProjectDialogKind = 'edit' | 'budget' | 'return' | 'decline' | 'stop' | 'delete' | 'close' | 'advance';

/** The dialogs behind `useProjectActions`. */
export function ProjectActionDialogs({
  project,
  dialog,
  onClose,
  onGone,
}: {
  project: WorkingGroupProject;
  dialog: ProjectDialogKind;
  onClose: () => void;
  onGone: () => void;
}) {
  const remove = useWgMutation(() => deleteWorkingGroupProject(project.id));
  const withReason = (step: typeof returnWorkingGroupProject) => (reason: string) =>
    step(project.id, { expectedVersion: project.version, reason });
  switch (dialog) {
    case 'edit':
      return <ProjectDialog groups={[]} initialGroupId={project.groupId ?? ''} project={project} onClose={onClose} />;
    case 'budget':
      return <ProjectBudgetDialog project={project} onClose={onClose} />;
    case 'close':
      return <CloseProjectDialog project={project} onClose={onClose} />;
    case 'advance':
      return <AdvanceDialog project={project} onClose={onClose} />;
    case 'return':
      return (
        <ReasonDialog
          heading="Ask for changes"
          label={project.title}
          fieldLabel="What should be different?"
          primary="Send back"
          save={withReason(returnWorkingGroupProject)}
          onClose={onClose}
        />
      );
    case 'decline':
      return (
        <ReasonDialog
          heading="Decline"
          label={project.title}
          fieldLabel="Reason"
          primary="Decline"
          hint="The group sees the reason. It can change the project and ask again."
          save={withReason(declineWorkingGroupProject)}
          onClose={onClose}
        />
      );
    case 'stop':
      return (
        <ReasonDialog
          heading="Stop the project"
          label={project.title}
          fieldLabel="Reason"
          primary="Stop the project"
          danger
          hint="Nothing more can be bought for it. What was bought already stays and can still be paid."
          save={withReason(stopWorkingGroupProject)}
          onClose={onClose}
        />
      );
    case 'delete':
      return (
        <DestructiveActionDialog
          open
          title="Delete project"
          fate="permanent"
          confirmLabel="Delete project"
          pending={remove.isPending}
          error={remove.isError ? taskErrorText(remove.error, 'It could not be deleted.') : undefined}
          onClose={onClose}
          onConfirm={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                onClose();
                onGone();
              },
            })
          }
        >
          <p>{project.title}</p>
          <p>Its cost plan, offers and planned purchases are deleted with it.</p>
        </DestructiveActionDialog>
      );
  }
}
