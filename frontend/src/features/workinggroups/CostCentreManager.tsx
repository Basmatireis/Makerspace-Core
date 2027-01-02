import { useState } from 'react';
import { Button, InlineNotification } from '@carbon/react';
import type { WorkingGroupFinanceRules, WorkingGroupRequestDefaults } from '../../api/generated/models';
import { setWorkingGroupFinanceRules } from '../../api/generated/working-groups/working-groups';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { useWgMutation } from './useWgMutation';
import { namedPerson, type PersonChoice } from '../users/personAddress';
import { WorkingGroupPersonCombo } from './WorkingGroupPersonCombo';

/** Asks once for the name that stands on every form for HTU, where the first form is signed. */
export function CostCentreManager({
  rules,
  request,
  missing,
  onSaved,
}: {
  rules: WorkingGroupFinanceRules;
  request: WorkingGroupRequestDefaults;
  /** Somebody tried to go on without a name. */
  missing: boolean;
  onSaved: () => void;
}) {
  const user = useCurrentUser();
  const [choice, setChoice] = useState<PersonChoice | null>(null);
  const save = useWgMutation((responsiblePersonId: string) => {
    const { unitKind, unitName, place, awarenessEmail } = request;
    return setWorkingGroupFinanceRules({
      expectedVersion: rules.version,
      projectThreshold: rules.projectThreshold,
      offersThreshold: rules.offersThreshold,
      request: { unitKind, unitName, place, awarenessEmail, responsiblePersonId },
    });
  });
  if (!hasPermission(user, PermissionId.working_group_financesmanage)) {
    return (
      <InlineNotification
        kind="warning"
        lowContrast
        hideCloseButton
        title="The cost centre manager is missing."
        subtitle="Their name stands on the form. Ask management to enter it in “Rules and limits”."
      />
    );
  }
  return (
    <div className="wg-ksv">
      <WorkingGroupPersonCombo
        id="wg-sign-ksv"
        titleText="Who is the cost centre manager?"
        helperText="The name stands on every form for HTU. The app asks only once."
        value={choice}
        onChange={setChoice}
        suggestions={[{ id: user.person.id, ...namedPerson(user.person) }]}
        invalid={save.isError || missing}
        invalidText={
          save.isError
            ? 'Choose somebody who manages the finances.'
            : 'Choose a person and save. The form needs the name.'
        }
      />
      <Button
        size="md"
        disabled={!choice || save.isPending}
        onClick={() => choice && save.mutate(choice.id, { onSuccess: onSaved })}
      >
        Save
      </Button>
    </div>
  );
}
