import { Button } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { getVisitorEnrollmentState } from '../../api/generated/visitor-enrollment/visitor-enrollment';
import { FullPageLoading } from '../../app/PageState';
import { VisitorWizard } from './VisitorWizard';

/**
 * The registration of a new visitor, opened by the kiosk when a check-in code belonged to nobody yet. The 202 of that
 * check-in set the enrollment cookies, so the state is available right away. A missing or expired context sends the
 * visitor back to the start with a hint instead of showing a half-usable form.
 */
export default function VisitorRegistration({
  onDone,
  onCancel,
}: {
  onDone: (displayName: string) => void;
  onCancel: () => void;
}) {
  const state = useQuery({
    queryKey: ['visitor-enrollment', 'state'],
    queryFn: ({ signal }) => getVisitorEnrollmentState({ signal }),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (state.isPending) return <FullPageLoading label="Loading registration" />;
  if (state.isError || !state.data)
    return (
      <main className="public-page">
        <h1 className="cds--type-heading-04">Registration timed out</h1>
        <p>Your registration timed out. Start again with your email.</p>
        <Button size="xl" onClick={onCancel}>
          Back to check-in
        </Button>
      </main>
    );
  return <VisitorWizard state={state.data} onDone={onDone} onCancel={onCancel} />;
}
