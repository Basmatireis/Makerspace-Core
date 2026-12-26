import { IconButton } from '@carbon/react';
import { Camera } from '@carbon/icons-react';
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

/** The picture beside the name, with the button that opens the picture dialog. */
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
  return (
    <span className="person-photo">
      <PersonAvatar
        firstName={person.firstName}
        lastName={person.lastName}
        profileImage={person.profileImage}
        size="lg"
      />
      {access.canEditProfileImage && (
        <span className="person-photo__edit">
          <IconButton
            label={person.profileImage ? 'Change picture' : 'Add picture'}
            kind="secondary"
            size="sm"
            align="right"
            disabled={upload.isPending || remove.isPending}
            onClick={() => onEditingChange(true)}
          >
            <Camera />
          </IconButton>
        </span>
      )}
      <ProfilePictureEditor
        id="person-profile-image"
        open={editing}
        onOpenChange={onEditingChange}
        firstName={person.firstName}
        lastName={person.lastName}
        profileImage={person.profileImage}
        canUpdate={access.canUpdateProfileImage}
        canRemove={access.canRemoveProfileImage}
        isUploading={upload.isPending}
        isRemoving={remove.isPending}
        removeError={remove.error}
        onUpload={(file) => upload.mutate(file)}
        onRemove={() => remove.mutate()}
      />
    </span>
  );
}
