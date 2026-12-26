import { useState } from 'react';
import { Button, Form, InlineNotification, Link as CarbonLink } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import type { Person, UpdatePersonRequest } from '../../../api/generated/models';
import { updatePerson } from '../../../api/generated/people/people';
import { StackCard } from '../../../app/components/CardList';
import { useNotify } from '../../../app/toasts';
import { authQueryKey } from '../../auth/auth';
import { PersonFields, type PersonFormValues, toPersonPatch } from '../PersonForm';
import { peopleKeys } from '../queries';
import type { PersonDetailAccess } from './personDetailAccess';

type Props = {
  person: Person;
  own: boolean;
  /** The email is the login email of an account, so it does not change with the other details. */
  hasAccount: boolean;
  access: PersonDetailAccess;
  /** Opens the dialog for the login email, for people who may change it. */
  onChangeEmail?: () => void;
};

/** Name, contact and membership data. The fields are the display: change one and save. */
export function DetailsCard({ person, own, hasAccount, access, onChangeEmail }: Props) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [failed, setFailed] = useState(false);
  const { canEditPerson, canReadMatriculation, canEditMatriculation, canEditMemberSince } = access;
  const form = useForm<PersonFormValues>({
    defaultValues: {
      firstName: person.firstName,
      lastName: person.lastName,
      email: person.email ?? '',
      phone: person.phone ?? '',
      matriculationNumber: person.matriculationNumber ?? '',
      memberSince: person.memberSince,
    },
  });
  const { isDirty, dirtyFields } = form.formState;
  const save = useMutation({
    mutationFn: (request: UpdatePersonRequest) => updatePerson(person.id, request),
    onSuccess: async (updated) => {
      notify({ kind: 'success', title: 'Details saved' });
      queryClient.setQueryData(peopleKeys.detail(person.id), updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: peopleKeys.lists() }),
        ...(own ? [queryClient.invalidateQueries({ queryKey: authQueryKey })] : []),
      ]);
    },
    onError: () => setFailed(true),
  });
  const submit = form.handleSubmit((values) => {
    setFailed(false);
    save.mutate(
      toPersonPatch(values, dirtyFields, person.version, canEditMatriculation, {
        includeEmail: !hasAccount,
        canWriteMemberSince: canEditMemberSince,
      }),
    );
  });

  return (
    <StackCard title={own ? 'Your details' : 'Details'}>
      <Form className="person-details" aria-label="Details" onSubmit={(event) => void submit(event)}>
        {failed && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Details not saved"
            subtitle="They may have changed meanwhile. Reload the page and try again."
          />
        )}
        <PersonFields
          form={form}
          showMatriculation={canReadMatriculation}
          editMatriculation={canEditMatriculation}
          readOnly={!canEditPerson}
          showMemberSince={canEditPerson && canEditMemberSince}
          editMemberSince={canEditMemberSince}
          email={
            hasAccount ? (
              <div className="person-details__email">
                <span className="cds--label">Email</span>
                <p>{person.email ?? 'Not given'}</p>
                <small>
                  {own ? 'You sign in with it.' : 'They sign in with it.'}{' '}
                  {onChangeEmail ? (
                    <CarbonLink as="button" type="button" size="sm" onClick={onChangeEmail}>
                      Change email
                    </CarbonLink>
                  ) : (
                    own && 'The team can change it.'
                  )}
                </small>
              </div>
            ) : undefined
          }
        />
        {canEditPerson && (
          <div className="person-details__buttons">
            <Button type="submit" size="md" disabled={!isDirty || save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
            {isDirty && !save.isPending && (
              <Button type="button" size="md" kind="ghost" onClick={() => form.reset()}>
                Discard
              </Button>
            )}
          </div>
        )}
      </Form>
    </StackCard>
  );
}
