import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, InlineNotification, Link, RadioButton, RadioButtonGroup, Tag } from '@carbon/react';
import { DocumentPdf, Download, Launch } from '@carbon/icons-react';
import type { WorkingGroupForm } from '../../api/generated/models';
import {
  downloadWorkingGroupFormPdf,
  sendWorkingGroupForm,
  uploadWorkingGroupFormSigned,
} from '../../api/generated/working-groups/working-groups';
import { apiErrorCode } from '../../api/http-client';
import { useNotify } from '../../app/toasts';
import { saveBlob } from '../configtransfer/helpers';
import { formatMoney } from '../orders/formatting';
import { CostCentreManager } from './CostCentreManager';
import { Shell } from './DialogShell';
import { fileHeaders, fileProblem } from './financeModel';
import { financeRulesOptions } from './financeQueries';
import { FORM_NAME, HTU_ADDRESS, SIGNATURE_SERVICE } from './formModel';
import { taskErrorText, useWgMutation } from './useWgMutation';

const WEAK = 'Signed, but not with an official signature.';
const ONLY_OFFICIAL = 'HTU only accepts qualified signatures such as ID Austria.';

type Means = 'digital' | 'paper';

/** The name of the download; the signed copy usually keeps it and gets an addition. */
const fileName = (form: WorkingGroupForm, index: number) =>
  `${FORM_NAME[form.kind].de}-${index + 1}-${form.title
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .slice(0, 40)}`;

/** Finds the form a signed file belongs to: the one with its name first, then the server compares the content. */
async function uploadSigned(files: readonly File[], forms: readonly WorkingGroupForm[]) {
  const result = [...forms];
  for (const file of files) {
    const order = result
      .map((form, index) => ({ form, index }))
      .filter(({ form }) => form.canSign && form.waitingFor)
      .sort((a, b) => {
        const named = (entry: typeof a) => Number(file.name.startsWith(fileName(entry.form, entry.index)));
        return named(b) - named(a);
      });
    let refused: unknown = new Error('No form left');
    for (const { form, index } of order) {
      try {
        result[index] = await uploadWorkingGroupFormSigned(form.id, file, {
          headers: { ...fileHeaders(file), 'X-Expected-Version': String(form.version) },
        });
        refused = null;
        break;
      } catch (error) {
        refused = error;
        if (apiErrorCode(error) !== 'form_does_not_match') break;
      }
    }
    if (refused) throw refused;
  }
  return result;
}

/** Download, sign outside of the app, upload, hand in. One form or several at once. */
export function SignDialog({ forms: initial, onClose }: { forms: readonly WorkingGroupForm[]; onClose: () => void }) {
  const notify = useNotify();
  const [forms, setForms] = useState<readonly WorkingGroupForm[]>(initial);
  // Paper that carries the first signature by hand gets the second one the same way.
  const onlyPaper = initial.some((form) => form.onPaper && form.waitingFor);
  const [means, setMeans] = useState<Means>(onlyPaper ? 'paper' : 'digital');
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const many = forms.length > 1;
  const signed = forms.every((form) => !form.waitingFor);
  const passedOn = forms.some((form) => form.waitingFor && !form.canSign && !form.canSend);
  // An advance that goes with the Projektantrag is sent with that; alone it only gets its signatures here.
  const alone = forms.every((form) => form.withRequest);
  const canSend = forms.every((form) => form.canSend || (form.withRequest && !form.waitingFor));
  // An advance the recipient has not signed yet: on paper that only records the signature.
  const recipient = forms.some((form) => form.waitingFor === 'recipient');
  const again = initial.some((before, index) => before.waitingFor !== forms[index].waitingFor) && !signed && !passedOn;
  const paperInvoice = forms.some((form) => form.invoices.some((invoice) => invoice.original === 'paper'));
  const offers = forms.some((form) => form.offerFiles > 0);
  const rules = useQuery(financeRulesOptions).data;
  // Without the cost centre manager the form has an empty field, and HTU does not take it.
  const unnamed = !signed && !passedOn && rules?.request && !rules.request.responsiblePerson ? rules.request : null;
  const weak = forms.flatMap((form) => form.signatures).some((signature) => !signature.qualified);

  const download = useWgMutation(async () => {
    for (const [index, form] of forms.entries()) {
      if (form.waitingFor || means === 'paper') {
        saveBlob(await downloadWorkingGroupFormPdf(form.id), `${fileName(form, index)}.pdf`);
      }
    }
    setLoaded(true);
  });
  const upload = useWgMutation(async (files: readonly File[]) => {
    const problem = files.map((file) => fileProblem(file)).find(Boolean);
    if (problem) throw new Error(problem);
    setMissing(false);
    setForms(await uploadSigned(files, forms));
    setLoaded(false);
  });
  const send = useWgMutation(async () => {
    const sent = [...forms];
    // On paper the signature of an advance is noted before the Projektantrag takes it along.
    const order = [...forms.entries()].sort(([, a], [, b]) => Number(b.withRequest) - Number(a.withRequest));
    for (const [index, form] of order) {
      if (form.status !== 'sign' || (form.withRequest && (means === 'digital' || !form.waitingFor))) continue;
      sent[index] = await sendWorkingGroupForm(form.id, {
        expectedVersion: form.version,
        onPaper: means === 'paper',
      });
      setForms([...sent]);
    }
  });

  const passOn = passedOn || !canSend || (alone && means === 'digital');
  const primary = passOn
    ? 'Done'
    : means === 'digital'
      ? 'Send to HTU'
      : recipient || alone
        ? 'It is signed on paper'
        : 'I handed it in';
  const submit = () => {
    if (unnamed) {
      setMissing(true);
      return;
    }
    if (means === 'digital' && !signed && !passedOn) {
      setMissing(true);
      return;
    }
    if (passOn) {
      onClose();
      return;
    }
    send.mutate(undefined, {
      onSuccess: () => {
        notify({
          kind: 'success',
          title: means === 'digital' ? 'Sent to HTU' : recipient || alone ? 'Signature noted' : 'Marked as handed in',
        });
        onClose();
      },
    });
  };
  const failed = send.error ?? download.error;
  const title = many ? `Sign ${forms.length} forms` : `Sign the ${FORM_NAME[forms[0].kind].de}`;

  return (
    <Shell
      heading={title}
      label={many ? 'Forms for HTU' : forms[0].title}
      size="md"
      primary={primary}
      pending={send.isPending}
      pendingText="Sending…"
      error={failed ? taskErrorText(failed, 'It did not work. Check your connection and try again.') : undefined}
      onClose={onClose}
      onSubmit={submit}
    >
      <ul className="wg-files">
        {forms.map((form) => (
          <li key={form.id}>
            <DocumentPdf size={20} />
            <span>
              <strong>{FORM_NAME[form.kind].de}</strong>
              <small>{form.title}</small>
            </span>
            {!form.waitingFor && (
              <Tag size="sm" type="green">
                Signed
              </Tag>
            )}
            <span>{formatMoney(form.amount)}</span>
          </li>
        ))}
      </ul>
      {unnamed && rules && (
        <CostCentreManager rules={rules} request={unnamed} missing={missing} onSaved={() => setMissing(false)} />
      )}
      {!passedOn && !unnamed && !onlyPaper && (
        <RadioButtonGroup
          legendText="How do you sign?"
          name="wg-sign-means"
          valueSelected={means}
          onChange={(value) => setMeans(value as Means)}
        >
          <RadioButton id="wg-sign-digital" value="digital" labelText="With ID Austria" />
          <RadioButton id="wg-sign-paper" value="paper" labelText="On paper" />
        </RadioButtonGroup>
      )}
      {paperInvoice && means === 'digital' && !passedOn && !unnamed && (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          title="One invoice came on paper."
          subtitle="That paper is the original. Bring it to the HTU office as well."
        />
      )}
      {unnamed ? null : passedOn ? (
        <InlineNotification
          kind={weak ? 'warning' : 'success'}
          lowContrast
          hideCloseButton
          title={weak ? WEAK : 'Signature found.'}
          subtitle={weak ? ONLY_OFFICIAL : 'Management signs it next.'}
        />
      ) : means === 'paper' ? (
        <ol className="wg-do">
          <li>
            <div>
              <strong>Print {many ? 'the forms' : 'the form'}</strong>
              <p>Everything is filled in already.</p>
            </div>
            <Button
              kind="tertiary"
              size="md"
              renderIcon={Download}
              disabled={download.isPending}
              onClick={() => download.mutate(undefined)}
            >
              Download
            </Button>
          </li>
          <li>
            <div>
              <strong>Sign by hand</strong>
              {forms.some((form) => form.invoices.length > 0) && (
                <p>
                  {paperInvoice ? 'Attach the paper invoices' : 'Add a printout of the invoices'}
                  {offers ? ' and the offers. You find the offers in the cost plan of the project.' : '.'}
                </p>
              )}
            </div>
          </li>
          <li>
            <div>
              <strong>
                {canSend && !recipient && !alone ? 'Bring it to the HTU office' : 'Give it to management'}
              </strong>
              <p>{canSend && !recipient && !alone ? HTU_ADDRESS : 'It needs the signature of management, too.'}</p>
            </div>
          </li>
        </ol>
      ) : (
        <ol className="wg-do">
          <li className={loaded || signed ? 'is-done' : ''}>
            <div>
              <strong>Download {many ? 'the forms' : 'the form'}</strong>
              <p>
                {again ? 'With the first signature. Sign it once more as management.' : 'All fields are filled in.'}
              </p>
            </div>
            {!signed && (
              <Button
                kind={loaded ? 'ghost' : 'primary'}
                size="md"
                renderIcon={Download}
                disabled={download.isPending}
                onClick={() => download.mutate(undefined)}
              >
                Download
              </Button>
            )}
          </li>
          <li className={signed ? 'is-done' : ''}>
            <div>
              <strong>Sign with ID Austria</strong>
              <p>In the signature service of oesterreich.gv.at. You confirm it on your phone.</p>
            </div>
            {!signed && (
              <Link href={SIGNATURE_SERVICE} target="_blank" rel="noopener noreferrer" renderIcon={Launch}>
                Open
              </Link>
            )}
          </li>
          <li className={signed ? 'is-done' : ''}>
            <div>
              <strong>Upload the signed {many ? 'files' : 'file'}</strong>
              {!signed && !upload.isError && (
                <p>{many ? 'All at once. The app finds out what belongs where.' : 'The app checks the signature.'}</p>
              )}
              {signed && <SignatureFound forms={forms} weak={weak} />}
              {upload.isError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="Not accepted"
                  subtitle={
                    apiErrorCode(upload.error)
                      ? taskErrorText(upload.error, 'The file could not be read.')
                      : upload.error.message
                  }
                />
              )}
              {missing && !signed && <p className="wg-buyrow__error">Upload the signed file first.</p>}
            </div>
            {!signed && (
              <>
                <input
                  ref={input}
                  type="file"
                  className="wg-visually-hidden"
                  tabIndex={-1}
                  accept="application/pdf"
                  multiple={many}
                  aria-label={many ? 'Signed files' : 'Signed file'}
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = '';
                    if (files.length > 0) upload.mutate(files);
                  }}
                />
                <Button
                  kind="tertiary"
                  size="md"
                  disabled={upload.isPending}
                  onClick={() => {
                    upload.reset();
                    input.current?.click();
                  }}
                >
                  {upload.isPending ? 'Checking…' : 'Upload'}
                </Button>
              </>
            )}
          </li>
        </ol>
      )}
      {means === 'digital' && signed && alone && (
        <p className="wg-helper">It goes to HTU together with the Projektantrag.</p>
      )}
      {means === 'digital' && signed && !alone && (
        <p className="wg-helper">
          “Send to HTU” mails {many ? 'the forms' : 'the form'} to HTU, together with{' '}
          {forms.some((form) => form.kind === 'project_request')
            ? 'the cost plan, the offers and the awareness concept if there is one'
            : offers
              ? 'the files of the invoices and the offers'
              : 'the files of the invoices'}
          .
        </p>
      )}
    </Shell>
  );
}

function SignatureFound({ forms, weak }: { forms: readonly WorkingGroupForm[]; weak: boolean }) {
  const signers = [...new Set(forms.flatMap((form) => form.signatures.map((signature) => signature.signer)))];
  return (
    <InlineNotification
      kind={weak ? 'warning' : 'success'}
      lowContrast
      hideCloseButton
      title={weak ? WEAK : 'Signature found.'}
      subtitle={weak ? `${signers.join(', ')}. ${ONLY_OFFICIAL}` : `${signers.join(', ')}. The form was not changed.`}
    />
  );
}
