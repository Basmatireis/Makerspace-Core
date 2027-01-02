import type { WorkingGroupProject } from '../../api/generated/models';
import {
  approveWorkingGroupProject,
  createWorkingGroupProjectRequestForm,
  reopenWorkingGroupProject,
  returnWorkingGroupProjectAdvance,
  submitWorkingGroupProject,
} from '../../api/generated/working-groups/working-groups';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { useDialogOpener } from './useDialogOpener';
import { useFormActions } from './useFormActions';
import { saveErrorText, useWgMutation } from './useWgMutation';
import { ProjectActionDialogs, type ProjectDialogKind } from './ProjectActionDialogs';

const STEPS = {
  submit: submitWorkingGroupProject,
  approve: approveWorkingGroupProject,
  reopen: reopenWorkingGroupProject,
  requestForm: createWorkingGroupProjectRequestForm,
  advanceBack: returnWorkingGroupProjectAdvance,
};

/** Everything that can be done with a project, for its page and its panel. Render `dialogs` once. */
export function useProjectActions(project: WorkingGroupProject, onGone: () => void) {
  const finance = hasPermission(useCurrentUser(), PermissionId.working_group_financesmanage);
  const forms = useFormActions();
  const opened = useDialogOpener<ProjectDialogKind>();
  const act = useWgMutation((step: keyof typeof STEPS) =>
    STEPS[step](project.id, { expectedVersion: project.version }),
  );
  return {
    /** The viewer manages the finances. */
    finance,
    run: (step: keyof typeof STEPS) => act.mutate(step),
    open: opened.open,
    forms,
    busy: act.isPending,
    error: saveErrorText(act.error),
    dialogs: (
      <>
        {opened.value && (
          <ProjectActionDialogs project={project} dialog={opened.value} onClose={opened.close} onGone={onGone} />
        )}
        {forms.dialogs}
      </>
    ),
  };
}

export type ProjectActions = ReturnType<typeof useProjectActions>;
