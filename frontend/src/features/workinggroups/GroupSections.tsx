import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  Button,
  InlineNotification,
  Link as CarbonLink,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextArea,
  TextInput,
} from '@carbon/react';
import { Add, TrashCan } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { WorkingGroup, WorkingGroupMember } from '../../api/generated/models';
import {
  addWorkingGroupMember,
  removeWorkingGroupMember,
  setWorkingGroupLead,
  updateWorkingGroup,
} from '../../api/generated/working-groups/working-groups';
import { ApiError, apiErrorCode } from '../../api/http-client';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { useNotify } from '../../app/toasts';
import { SettingsSection } from '../settings/SettingsPageLayout';
import type { PersonChoice } from '../users/personAddress';
import { PersonLine } from '../users/PersonLine';
import { WorkingGroupPersonCombo } from './WorkingGroupPersonCombo';
import { workingGroupKeys } from './queries';
import { fieldErrorText } from './useWgMutation';
import './workinggroups.scss';

const staleMessage = 'Someone else changed this group. The latest values are shown; make your change again.';
const genericMessage = 'Check your connection and try again.';

function useInvalidate() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: workingGroupKeys.all });
}

/** Maps the common failures of the group endpoints; `specific` holds the codes of the calling section. */
function failure(error: unknown, specific: Record<string, string> = {}): string {
  const code = apiErrorCode(error);
  if (code && specific[code]) return specific[code];
  if (code === 'stale_write') return staleMessage;
  if (error instanceof ApiError && error.status === 403) return 'You may not change this group.';
  const named = fieldErrorText(error);
  if (named) return named;
  if (error instanceof ApiError && error.status === 422) return 'Check the fields and try again.';
  return genericMessage;
}

function Failure({ title, error, specific }: { title: string; error: unknown; specific?: Record<string, string> }) {
  if (!error) return null;
  return (
    <InlineNotification kind="error" lowContrast hideCloseButton title={title} subtitle={failure(error, specific)} />
  );
}

type GroupValues = { name: string; description: string; chatUrl: string };

function validChatUrl(value: string): true | string {
  const text = value.trim();
  if (text === '') return true;
  try {
    return new URL(text).protocol === 'https:' || 'Enter a link that starts with https://.';
  } catch {
    return 'Enter a link that starts with https://.';
  }
}

/** Name (management only), description and chat link, saved with the version the form was loaded with. */
export function GroupForm({ group }: { group: WorkingGroup }) {
  const invalidate = useInvalidate();
  const notify = useNotify();
  const { control, handleSubmit } = useForm<GroupValues>({
    defaultValues: { name: group.name, description: group.description, chatUrl: group.chatUrl ?? '' },
  });
  const save = useMutation({
    mutationFn: (values: GroupValues) =>
      updateWorkingGroup(group.id, {
        expectedVersion: group.version,
        ...(group.canManage ? { name: values.name.trim() } : {}),
        description: values.description.trim(),
        chatUrl: values.chatUrl.trim() || null,
      }),
    onSuccess: async () => {
      await invalidate();
      notify({ kind: 'success', title: 'Group saved' });
    },
    onError: () => void invalidate(),
  });
  return (
    <SettingsSection title="Group">
      <form className="wg-form" onSubmit={(event) => void handleSubmit((values) => save.mutate(values))(event)}>
        <Stack gap={6}>
          <Failure
            title="Group not saved"
            error={save.error}
            specific={{ working_group_exists: 'A working group with this name already exists.' }}
          />
          <Controller
            control={control}
            name="name"
            rules={{
              validate: (value) =>
                (value.trim() !== '' && value.trim().length <= 80) || 'Enter a name of up to 80 characters.',
            }}
            render={({ field, fieldState }) => (
              <TextInput
                id={`wg-name-${group.id}`}
                labelText="Name"
                helperText={group.canManage ? undefined : 'Only management renames a group.'}
                readOnly={!group.canManage}
                invalid={Boolean(fieldState.error) || apiErrorCode(save.error) === 'working_group_exists'}
                invalidText={fieldState.error?.message ?? 'A working group with this name already exists.'}
                {...field}
              />
            )}
          />
          <Controller
            control={control}
            name="description"
            rules={{ maxLength: { value: 500, message: 'Enter up to 500 characters.' } }}
            render={({ field, fieldState }) => (
              <TextArea
                id={`wg-description-${group.id}`}
                labelText="What the group looks after"
                rows={3}
                maxCount={500}
                enableCounter
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
                {...field}
              />
            )}
          />
          <Controller
            control={control}
            name="chatUrl"
            rules={{ validate: validChatUrl }}
            render={({ field, fieldState }) => (
              <TextInput
                id={`wg-chat-${group.id}`}
                labelText="Link to the group chat"
                helperText="Only members see the link."
                placeholder="https://"
                invalid={Boolean(fieldState.error)}
                invalidText={fieldState.error?.message}
                {...field}
              />
            )}
          />
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </Stack>
      </form>
    </SettingsSection>
  );
}

/** Members with Remove, the add-a-member field and, for management, the lead picker. */
export function PeopleSection({ group }: { group: WorkingGroup }) {
  const invalidate = useInvalidate();
  const notify = useNotify();
  const [removing, setRemoving] = useState<WorkingGroupMember | null>(null);
  const [newMember, setNewMember] = useState<PersonChoice | null>(null);
  const [newLead, setNewLead] = useState<PersonChoice | null>(null);
  const memberChoices = group.members.map((member): PersonChoice => ({
    id: member.personId,
    displayName: member.displayName,
    sharesName: member.sharesName,
    email: member.email,
    profileImageUrl: member.profileImageUrl,
  }));
  const add = useMutation({
    mutationFn: (person: PersonChoice) => addWorkingGroupMember(group.id, { personId: person.id }),
    onSuccess: async (_, person) => {
      setNewMember(null);
      await invalidate();
      notify({ kind: 'success', title: 'Member added', subtitle: person.displayName });
    },
    onError: () => void invalidate(),
  });
  const remove = useMutation({
    mutationFn: (person: WorkingGroupMember) => removeWorkingGroupMember(group.id, person.personId),
    onSuccess: () => setRemoving(null),
    onSettled: () => invalidate(),
  });
  const lead = useMutation({
    mutationFn: (person: PersonChoice) => setWorkingGroupLead(group.id, { personId: person.id }),
    onSuccess: async (_, person) => {
      setNewLead(null);
      await invalidate();
      notify({ kind: 'success', title: 'Group lead changed', subtitle: person.displayName });
    },
    onError: () => void invalidate(),
  });
  return (
    <SettingsSection title="People">
      <Stack gap={6}>
        <Table aria-label="Members" size="md">
          <TableHead>
            <TableRow>
              <TableHeader>Name</TableHeader>
              <TableHeader>Role</TableHeader>
              <TableHeader>
                <span className="cds--visually-hidden">Actions</span>
              </TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {group.members.length === 0 && (
              <TableRow>
                <TableCell colSpan={3}>This group has no members.</TableCell>
              </TableRow>
            )}
            {group.members.map((member) => (
              <TableRow key={member.personId}>
                <TableCell>{member.displayName}</TableCell>
                <TableCell>{member.isLead ? 'Group lead' : 'Member'}</TableCell>
                <TableCell>
                  {!member.isLead && (
                    <Button
                      kind="ghost"
                      size="sm"
                      hasIconOnly
                      renderIcon={TrashCan}
                      iconDescription={`Remove ${member.displayName}`}
                      tooltipPosition="left"
                      disabled={remove.isPending}
                      onClick={() => {
                        remove.reset();
                        setRemoving(member);
                      }}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <DestructiveActionDialog
          open={removing !== null}
          title={`Remove ${removing?.displayName ?? ''} from ${group.name}?`}
          fate="none"
          confirmLabel="Remove member"
          pending={remove.isPending}
          error={
            remove.isError
              ? failure(remove.error, { working_group_lead_required: 'Choose another lead first.' })
              : undefined
          }
          onClose={() => setRemoving(null)}
          onConfirm={() => removing && remove.mutate(removing)}
        >
          {removing && <PersonLine person={removing} personId={removing.personId} />}
          <p>They no longer see what is only for members. You can add them again at any time.</p>
        </DestructiveActionDialog>
        <Failure
          title="Member not added"
          error={add.error}
          specific={{ working_group_member_exists: 'This person is already a member.' }}
        />
        <div className="wg-add">
          <WorkingGroupPersonCombo
            id={`wg-add-member-${group.id}`}
            titleText="Add a member"
            helperText="Visitors and people already in the group are not listed."
            accepts={(person) => !group.members.some((member) => member.personId === person.id)}
            value={newMember}
            onChange={setNewMember}
          />
          <Button
            renderIcon={Add}
            disabled={!newMember || add.isPending}
            onClick={() => newMember && add.mutate(newMember)}
          >
            Add member
          </Button>
        </div>
        {group.canManage && (
          <>
            <Failure title="Lead not changed" error={lead.error} />
            <div className="wg-add">
              <WorkingGroupPersonCombo
                id={`wg-lead-${group.id}`}
                titleText="Group lead"
                helperText="The new lead becomes a member."
                value={
                  newLead ??
                  (group.lead
                    ? (memberChoices.find((member) => member.id === group.lead?.personId) ?? {
                        id: group.lead.personId,
                        displayName: group.lead.displayName,
                      })
                    : null)
                }
                onChange={setNewLead}
                suggestions={memberChoices}
              />
              <Button
                kind="tertiary"
                disabled={!newLead || newLead.id === group.lead?.personId || lead.isPending}
                onClick={() => newLead && lead.mutate(newLead)}
              >
                Set group lead
              </Button>
            </div>
          </>
        )}
      </Stack>
    </SettingsSection>
  );
}

/** What the group looks after. Which group a machine or place belongs to is set in Workshop. */
export function MachinesAndPlacesSection({ group }: { group: WorkingGroup }) {
  const names = [...group.machines, ...group.places].map((item) => item.name).sort((a, b) => a.localeCompare(b));
  return (
    <SettingsSection title="Machines and places">
      <p>{names.length > 0 ? names.join(', ') : 'No machines or places yet.'}</p>
      <p className="wg-muted">
        {group.canManage
          ? 'Choose the group of a machine in its settings, and add places in the list of machines.'
          : 'Management assigns machines and places.'}{' '}
        <CarbonLink as={Link} to="/workshop/machines">
          Open Machines
        </CarbonLink>
      </p>
    </SettingsSection>
  );
}
