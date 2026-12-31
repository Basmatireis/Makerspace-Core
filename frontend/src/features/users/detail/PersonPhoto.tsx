import { IconButton } from '@carbon/react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Person, ProfileImage } from '../../../api/generated/models';
import { deletePersonProfileImage, getPutPersonProfileImageUrl } from '../../../api/generated/people/people';
import { apiFetch } from '../../../api/http-client';
import { useNotify } from '../../../app/toasts';
import { authQueryKey } from '../../auth/auth';
import { PersonAvatar } from '../PersonAvatar';
import { ProfilePictureEditor } from '../ProfilePictureEditor';
import { refreshPersonData } from '../queries';
import type { PersonDetailAccess } from './personDetailAccess';

type Props = {
  person: Person;
  own: boolean;
  access: PersonDetailAccess;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
};

/** The picture beside the name; for people who may change it, it is the button that opens the picture dialog. */
export function PersonPhoto({ person, own, access, editing, onEditingChange }: Props) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const refresh = () =>
    Promise.all([
      refreshPersonData(queryClient, person.id),
      ...(own ? [queryClient.invalidateQueries({ queryKey: authQueryKey })] : []),
    ]);
  const upload = useMutation({
    mutationFn: (file: File) =>
      apiFetch<ProfileImage>(getPutPersonProfileImageUrl(person.id, { expectedVersion: person.version }), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': file.name,
          'X-Profile-Image-Source': own ? 'self_upload' : 'admin_upload',
        },
        body: file,
      }),
    onSuccess: refresh,
    onError: () =>
      notify({
        kind: 'error',
        title: 'Picture not updated',
        subtitle: 'Use a JPEG, PNG, or WebP image up to 8 MiB and 4096×4096 pixels.',
      }),
  });
  const remove = useMutation({
    mutationFn: () => deletePersonProfileImage(person.id, { expectedVersion: person.version }),
    onSuccess: refresh,
  });
  const avatar = (
    <PersonAvatar
      personId={person.id}
      name={`${person.firstName} ${person.lastName}`}
      profileImage={person.profileImage}
      size="sm"
    />
  );
  return (
    <>
      {access.canEditProfileImage ? (
        <IconButton
          className="person-photo"
          label={person.profileImage ? 'Change picture' : 'Add picture'}
          kind="ghost"
          size="md"
          align="bottom-start"
          disabled={upload.isPending || remove.isPending}
          onClick={() => onEditingChange(true)}
        >
          {avatar}
        </IconButton>
      ) : (
        avatar
      )}
      {/* The header of the app is always dark and lies over the page; the dialog belongs to neither. */}
      {createPortal(
        <ProfilePictureEditor
          id="person-profile-image"
          open={editing}
          onOpenChange={onEditingChange}
          personId={person.id}
          name={`${person.firstName} ${person.lastName}`}
          profileImage={person.profileImage}
          canUpdate={access.canUpdateProfileImage}
          canRemove={access.canRemoveProfileImage}
          isUploading={upload.isPending}
          isRemoving={remove.isPending}
          removeError={remove.error}
          onUpload={(file) => upload.mutate(file)}
          onRemove={() => remove.mutate()}
        />,
        document.body,
      )}
    </>
  );
}
