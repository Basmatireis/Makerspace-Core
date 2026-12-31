import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { WebsitePost } from '../../api/generated/models';
import { deleteWebsitePost } from '../../api/generated/website/website';
import { useNotify } from '../../app/toasts';
import { mediaKeys } from '../media/library';
import { postStatus } from './model';
import { DeleteDialog } from './parts';
import { websiteKeys } from './queries';

const CONSEQUENCE = {
  Draft: 'The draft was never on the website.',
  Planned: 'It will not appear on the website.',
  Online: 'It disappears from the website at once, and links to it stop working.',
};

/** Asks before a post is deleted for good, whatever state it is in. Its pictures stay in Media. */
export function DeletePostDialog({
  post,
  onClose,
  onDeleted,
}: {
  post: WebsitePost;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const remove = useMutation({
    mutationFn: () => deleteWebsitePost(post.id, { expectedVersion: post.version }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: websiteKeys.post(post.id) });
      void queryClient.invalidateQueries({ queryKey: websiteKeys.posts() });
      // Media shows where its pictures are used.
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all });
      notify({ kind: 'success', title: 'Article deleted' });
      onClose();
      onDeleted?.();
    },
  });
  return (
    <DeleteDialog title="Delete article" mutation={remove} onClose={onClose}>
      <p>
        “{post.title.de}” is deleted for good. {CONSEQUENCE[postStatus(post, Date.now()).label]}
      </p>
    </DeleteDialog>
  );
}
