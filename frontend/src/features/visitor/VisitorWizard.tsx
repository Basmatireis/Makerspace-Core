import {
  Button,
  Checkbox,
  Form,
  InlineNotification,
  Modal,
  ProgressIndicator,
  ProgressStep,
  TextInput,
  Toggle,
} from '@carbon/react';
import { ArrowLeft, ArrowRight } from '@carbon/icons-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  submitVisitorEnrollment,
  type getVisitorEnrollmentState,
} from '../../api/generated/visitor-enrollment/visitor-enrollment';
import { ApiError, apiErrorCode } from '../../api/http-client';
import { useSecretMutation } from '../../api/use-secret-mutation';
import { BrandMark } from '../../app/BrandMark';
import { usePageTitle, useBranding } from '../branding/branding';
import { LegalDocumentLink, LegalLinks } from '../branding/LegalLinks';
import { LabRulesModal } from './components/LabRulesModal';
import { ProfilePhotoPicker, type ProfileImage } from './components/ProfilePhotoPicker';
import { useKeyboardAvoidance } from '../kiosk/useKeyboardAvoidance';
import { useInactivityPrompt } from './useInactivityPrompt';
import './visitor.scss';

const idleSeconds = 30;
const graceSeconds = 30;
type StepKey = 'about' | 'photo' | 'messages' | 'rules';
const stepTitles: Record<StepKey, string> = {
  about: 'About you',
  photo: 'Profile photo',
  messages: 'Messages',
  rules: 'Lab Rules',
};
type EnrollmentState = Awaited<ReturnType<typeof getVisitorEnrollmentState>>;

// Up to four steps that each fit one tablet screen. The visitor's email was verified with a mailed code at the check-in
// screen, and the server holds it in the enrollment context: it is shown here read-only and becomes the login. Names
// come first; the profile photo is a step of its own on a device that can take or upload one. Messages asks the
// notification consent of a tablet check-in, so a new visitor answers it right away; it is left out when no category
// needs consent. The Lab Rules step appears only when the Visitor role asks for them, because only then does
// enrollment record the confirmation. All entries live only in this component: leaving it (Back, Done or inactivity)
// unmounts it, which releases the camera and discards everything.
function BrandLockup() {
  const branding = useBranding();
  return (
    <div className="visitor-flow__header-end">
      <LegalLinks />
      <p className="visitor-flow__brand">
        <BrandMark kind="logo" className="visitor-flow__logo" />
        <span>{branding.identity.displayName}</span>
      </p>
    </div>
  );
}

export function VisitorWizard({
  state,
  onDone,
  onCancel,
}: {
  state: EnrollmentState;
  /** The visitor is registered and checked in. */
  onDone: (displayName: string) => void;
  onCancel: () => void;
}) {
  usePageTitle('Visitor registration');
  useKeyboardAvoidance();
  const queryClient = useQueryClient();
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  // The kiosk device decides how a photo can be provided; one that can neither take nor upload one skips the step.
  // The backend applies the same rule from the device's capabilities.
  const sources = { camera: state.capabilities.includes('camera'), upload: state.capabilities.includes('file_upload') };
  const photoRequired = sources.camera || sources.upload;
  const steps: StepKey[] = [
    'about',
    ...(photoRequired ? (['photo'] as const) : []),
    ...(state.consentCategories.length > 0 ? (['messages'] as const) : []),
    ...(state.labRulesRequired ? (['rules'] as const) : []),
  ];
  const current = steps[step];
  const lastStep = steps.length - 1;
  const [rulesOpen, setRulesOpen] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [rulesViewed, setRulesViewed] = useState(false);
  const [image, setImage] = useState<ProfileImage>();
  // While a photo is positioned, its "Retake photo" and "Use photo" buttons take the footer's place of Next.
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null);
  const [positioning, setPositioning] = useState(false);
  const [granted, setGranted] = useState<Record<string, boolean>>({});
  const [ready, setReady] = useState(false);
  const [rulesChanged, setRulesChanged] = useState(false);
  const [expired, setExpired] = useState(false);
  const mutation = useSecretMutation(submitVisitorEnrollment, { gcTime: 0 });
  const email = state.email ?? '';

  const inactivity = useInactivityPrompt({
    idleSeconds,
    graceSeconds,
    enabled: !expired,
    onTimeout: onCancel,
  });

  useEffect(() => {
    heading.current?.focus();
  }, [step, current]);

  const pending = mutation.isPending;
  const names = { firstName: firstName.trim(), lastName: lastName.trim() };

  const valid: Record<StepKey, boolean> = {
    about: names.firstName !== '' && names.lastName !== '',
    photo: Boolean(image),
    // Nothing is preselected and every answer may be "No".
    messages: true,
    rules: rulesViewed && ready && Boolean(state.currentLabRules),
  };

  const register = async () => {
    setRulesChanged(false);
    try {
      await mutation.mutateAsync({
        firstName: names.firstName,
        lastName: names.lastName,
        profileImageBase64: image?.base64 ?? null,
        profileImageFilename: image?.filename ?? null,
        labRulesAccepted: state.labRulesRequired && ready,
        consents: state.consentCategories.map((category) => ({
          categoryId: category.id,
          granted: granted[category.id] === true,
        })),
      });
      setImage(undefined);
      onDone(`${names.firstName} ${names.lastName}`);
    } catch (error) {
      if (apiErrorCode(error) === 'lab_rules_changed') {
        // A newer revision became effective while the visitor was filling in the form: load it, ask again.
        setReady(false);
        setRulesViewed(false);
        setRulesChanged(true);
        setStep(steps.indexOf('rules'));
        await queryClient.invalidateQueries({ queryKey: ['visitor-enrollment', 'state'] });
      } else if (error instanceof ApiError && error.status === 401) {
        // The enrollment context (15 minutes) ended or was cleared: the visitor starts again with their email.
        setExpired(true);
      }
      /* Other failures are rendered by the notification below. */
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid[current] || pending) return;
    if (step < lastStep) {
      setStep(step + 1);
      return;
    }
    await register();
  };

  const primaryLabel = step < lastStep ? 'Next' : mutation.isPending ? 'Submitting…' : 'Register and check in';

  if (expired)
    return (
      <main className="visitor-flow">
        <header className="visitor-flow__header visitor-flow__header--done">
          <BrandLockup />
        </header>
        <div className="visitor-flow__body">
          <h1 className="visitor-flow__title" tabIndex={-1} ref={(node) => node?.focus()}>
            Registration timed out
          </h1>
          <p className="visitor-flow__lead">Your registration timed out. Start again with your email.</p>
          <div>
            <Button size="xl" onClick={onCancel}>
              Back to check-in
            </Button>
          </div>
        </div>
      </main>
    );

  return (
    <main className="visitor-flow">
      <Form className="visitor-flow__form" noValidate onSubmit={(event) => void submit(event)}>
        <header className="visitor-flow__header">
          <Button type="button" kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={onCancel}>
            Back to check-in
          </Button>
          <BrandLockup />
        </header>

        <ProgressIndicator currentIndex={step} spaceEqually aria-label="Registration progress">
          {steps.map((key) => (
            <ProgressStep key={key} label={stepTitles[key]} />
          ))}
        </ProgressIndicator>

        <div className="visitor-flow__body">
          <p className="visitor-flow__eyebrow">
            Visitor registration · Step {step + 1} of {steps.length}
          </p>
          <h1 className="visitor-flow__title" tabIndex={-1} ref={heading}>
            {stepTitles[current]}
          </h1>

          {mutation.isError && apiErrorCode(mutation.error) !== 'lab_rules_changed' && !expired && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Registration not completed"
              subtitle="If your email already belongs to an account, go back and check in with it instead. Otherwise review your entries and try again."
            />
          )}

          {current === 'about' && (
            <div className="visitor-flow__email">
              <p className="visitor-flow__note">
                Both names are required. You sign in with your confirmed email and a new emailed code next time, with no
                password or PIN to remember. How we use your data is explained in the{' '}
                <LegalDocumentLink kind="privacy" inline>
                  privacy policy
                </LegalDocumentLink>
                .
              </p>
              <div className="visitor-flow__pair">
                <TextInput
                  id="visitor-first-name"
                  labelText="First name"
                  required
                  autoComplete="off"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                />
                <TextInput
                  id="visitor-last-name"
                  labelText="Last name"
                  required
                  autoComplete="off"
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                />
              </div>
              <TextInput
                id="visitor-email"
                type="email"
                labelText="Email"
                helperText="Confirmed with your code"
                readOnly
                value={email}
              />
            </div>
          )}

          {current === 'photo' && (
            <div className="visitor-flow__photo">
              <ProfilePhotoPicker
                image={image}
                sources={sources}
                required={photoRequired}
                camera={state.camera}
                actionsTarget={footerSlot}
                onPositioning={setPositioning}
                onConfirmed={() => {
                  if (step < lastStep) setStep(step + 1);
                }}
                onChange={setImage}
              />
            </div>
          )}

          {current === 'messages' && (
            <div className="visitor-flow__consent">
              <p className="visitor-flow__lead">
                Which messages may we send to {email}? Nothing is preselected, and you can continue with everything off.
              </p>
              <div className="visitor-flow__consent-list">
                {state.consentCategories.map((category) => (
                  <div key={category.id} className="visitor-flow__consent-item">
                    <div>
                      <p className="visitor-flow__consent-name" id={`visitor-consent-name-${category.id}`}>
                        {category.name}
                      </p>
                      <p className="visitor-flow__consent-description">{category.description}</p>
                    </div>
                    <Toggle
                      id={`visitor-consent-${category.id}`}
                      size="md"
                      aria-labelledby={`visitor-consent-name-${category.id}`}
                      labelA="No"
                      labelB="Yes"
                      toggled={granted[category.id] === true}
                      onToggle={(checked) => setGranted((answers) => ({ ...answers, [category.id]: checked }))}
                    />
                  </div>
                ))}
              </div>
              <p className="visitor-flow__note">
                Messages about your account, your visits and safety in the lab are always sent. Details in the{' '}
                <LegalDocumentLink kind="privacy" inline size="sm">
                  privacy policy
                </LegalDocumentLink>
                .
              </p>
            </div>
          )}

          {current === 'rules' &&
            (state.currentLabRules ? (
              <div className="visitor-flow__rules">
                {rulesChanged && (
                  <InlineNotification
                    kind="warning"
                    lowContrast
                    hideCloseButton
                    role="alert"
                    title="The Lab Rules changed"
                    subtitle="A newer revision became effective while you were filling in the form. Please read the new revision and accept it again."
                  />
                )}
                <p className="visitor-flow__lead">
                  Read the current Lab Rules (revision {state.currentLabRules.humanRevision}). By accepting them you are
                  checked in and may use the lab.
                </p>
                <div>
                  <Button type="button" kind="secondary" onClick={() => setRulesOpen(true)}>
                    View current Lab Rules PDF
                  </Button>
                  <LabRulesModal
                    open={rulesOpen}
                    revision={state.currentLabRules.humanRevision}
                    onClose={() => setRulesOpen(false)}
                    onReadToEnd={() => setRulesViewed(true)}
                  />
                </div>
                <Checkbox
                  id="visitor-ready"
                  labelText="I have read and accept the Lab Rules"
                  helperText={rulesViewed ? undefined : 'Open the Lab Rules and scroll to the end to confirm'}
                  disabled={!rulesViewed}
                  checked={ready}
                  onChange={(_, data) => setReady(data.checked)}
                />
              </div>
            ) : (
              <InlineNotification
                kind="warning"
                lowContrast
                hideCloseButton
                title="No current Lab Rules"
                subtitle="Enrollment cannot complete until an effective version is published."
              />
            ))}
        </div>

        <footer className="visitor-flow__footer">
          {step > 0 ? (
            <Button type="button" kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={() => setStep(step - 1)}>
              Back
            </Button>
          ) : (
            <span />
          )}
          <div ref={setFooterSlot} className="visitor-flow__footer-slot" />
          {!(current === 'photo' && positioning) && (
            <Button
              type="submit"
              size="xl"
              renderIcon={step < lastStep ? ArrowRight : undefined}
              disabled={!valid[current] || pending}
            >
              {primaryLabel}
            </Button>
          )}
        </footer>
      </Form>

      <Modal
        open={inactivity.prompting}
        size="sm"
        modalHeading="Are you still there?"
        primaryButtonText="Still here"
        secondaryButtonText="Leave"
        onRequestSubmit={inactivity.confirm}
        onRequestClose={inactivity.confirm}
        onSecondarySubmit={onCancel}
      >
        {inactivity.prompting && (
          <p role="timer">
            Returning to the start screen in {inactivity.secondsLeft} s. Everything you entered will be discarded.
          </p>
        )}
      </Modal>
    </main>
  );
}
