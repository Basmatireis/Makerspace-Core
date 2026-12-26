import { useRef, useState } from 'react';
import { InlineLoading, Link } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import type { WorkingGroupFormKind, WorkingGroupFormTemplate } from '../../api/generated/models';
import {
  getDownloadWorkingGroupFormTemplateUrl,
  listWorkingGroupFormTemplates,
  resetWorkingGroupFormTemplate,
  uploadWorkingGroupFormTemplate,
} from '../../api/generated/working-groups/working-groups';
import { formatDate } from '../../app/dateTime';
import { fileHeaders, fileProblem } from './financeModel';
import { TextButton } from './FormExtras';
import { FORM_NAME } from './formModel';
import { workingGroupKeys } from './queries';
import { saveErrorText, useWgMutation } from './useWgMutation';

/** The PDFs the app fills in. When HTU publishes a new one, management uploads it here. */
export function FormTemplates() {
  const templates = useQuery({
    queryKey: [...workingGroupKeys.all, 'finance', 'form-templates'],
    queryFn: ({ signal }) => listWorkingGroupFormTemplates({ signal }),
  });
  if (templates.isError) return <p>The forms could not be loaded.</p>;
  if (templates.isPending) return <InlineLoading description="Loading the forms" />;
  return (
    <>
      <p className="wg-helper wg-rules-hint">
        The app fills in the original PDFs of HTU. Upload the new file when HTU changes one; the app checks that all its
        fields are still there.
      </p>
      <ul className="wg-files">
        {templates.data.items.map((template) => (
          <Template key={template.kind} template={template} />
        ))}
      </ul>
    </>
  );
}

function Template({ template }: { template: WorkingGroupFormTemplate }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const upload = useWgMutation(({ kind, file }: { kind: WorkingGroupFormKind; file: File }) =>
    uploadWorkingGroupFormTemplate(kind, file, { headers: fileHeaders(file) }),
  );
  const reset = useWgMutation((kind: WorkingGroupFormKind) => resetWorkingGroupFormTemplate(kind));
  const name = FORM_NAME[template.kind];
  const error = problem ?? saveErrorText(upload.error ?? reset.error);
  return (
    <li>
      <span>
        {name.de}
        <small>
          {template.uploaded
            ? `Uploaded${template.uploadedAt ? ` ${formatDate(template.uploadedAt)}` : ''}`
            : 'Comes with the app'}
        </small>
        {error && <small className="wg-buyrow__error">{error}</small>}
      </span>
      <span className="wg-links">
        <Link href={getDownloadWorkingGroupFormTemplateUrl(template.kind)} download aria-label={`Download ${name.de}`}>
          Download
        </Link>
        <TextButton onClick={() => input.current?.click()}>
          {upload.isPending ? 'Uploading…' : 'Upload a new one'}
        </TextButton>
        {template.uploaded && (
          <TextButton
            onClick={() => {
              setProblem(undefined);
              upload.reset();
              reset.mutate(template.kind);
            }}
          >
            Back to the built-in one
          </TextButton>
        )}
      </span>
      <input
        ref={input}
        type="file"
        className="wg-visually-hidden"
        tabIndex={-1}
        accept="application/pdf"
        aria-label={`New ${name.de}`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          const refused = file.type !== 'application/pdf' ? 'Only a PDF.' : fileProblem(file);
          setProblem(refused);
          reset.reset();
          if (!refused) upload.mutate({ kind: template.kind, file });
        }}
      />
    </li>
  );
}
