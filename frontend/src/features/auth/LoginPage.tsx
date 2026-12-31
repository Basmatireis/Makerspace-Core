import { type ComponentType, type FormEvent, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Form,
  InlineNotification,
  Link as CarbonLink,
  PasswordInput,
  Stack,
  TextInput,
} from '@carbon/react';
import {
  ArrowRight,
  Email,
  FingerprintRecognition,
  Login,
  Password,
  PauseFilled,
  PlayFilledAlt,
} from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { requestEmailLoginCode } from '../../api/generated/authentication/authentication';
import { getStartOIDCLoginUrl, listOIDCLoginProviders } from '../../api/generated/oidc/oidc';
import type { LoginRequest, SecondFactorMethod } from '../../api/generated/models';
import { ApiError, apiErrorCode } from '../../api/http-client';
import { BrandMark } from '../../app/BrandMark';
import { useMediaQuery } from '../../app/components/useMediaQuery';
import { FullPageLoading } from '../../app/PageState';
import { isEmailAddress } from '../../app/email';
import {
  currentUserQueryOptions,
  notificationSettingsPath,
  useCurrentUserQuery,
  useEmailCodeLogin,
  useLogin,
} from './auth';
import { defaultPublicConfiguration, useBranding, usePageTitle } from '../branding/branding';
import { LegalLinks } from '../branding/LegalLinks';
import { KioskReturn } from './KioskReturn';
import { staySignedInWanted, wantStaySignedIn } from './staySignedIn';
import { useEmailLinkSignIn } from './useEmailLinkSignIn';
import type { MachineSceneProps } from './machine-scene/MachineScene';

// Second-factor and passkey code (including the base64url helpers) loads only when someone needs it.
const SecondFactorStep = lazy(() =>
  import('./mfa/SecondFactorStep').then(({ SecondFactorStep }) => ({ default: SecondFactorStep })),
);

// The scene is decoration: it loads after the form, and if it cannot load the form stays as it is.
const MachineScene = lazy<ComponentType<MachineSceneProps>>(() =>
  import('./machine-scene/MachineScene').then(
    ({ MachineScene }) => ({ default: MachineScene }),
    () => ({ default: () => null }),
  ),
);

// `origin: 'kiosk'` is set by the entrance kiosk's staff link so this page can offer the way back.
type LocationState = { from?: string; origin?: string } | null;

function safeReturnPath(state: LocationState): string {
  const path = state?.from;
  return path?.startsWith('/') && !path.startsWith('//') ? path : '/dashboard';
}

export function LoginPage() {
  const branding = useBranding();
  usePageTitle('Sign in');
  const navigate = useNavigate();
  const location = useLocation();
  const currentUser = useCurrentUserQuery();
  const queryClient = useQueryClient();
  const [secondFactor, setSecondFactor] = useState<readonly SecondFactorMethod[] | null>(null);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const loginMutation = useLogin();
  const emailCodeMutation = useEmailCodeLogin();
  // The answer is the same for every address, so only a transport failure can show.
  const sendCodeMutation = useMutation({ mutationFn: (email: string) => requestEmailLoginCode({ email }) });
  const oidcProviders = useQuery({
    queryKey: ['oidc', 'login-providers'],
    queryFn: ({ signal }) => listOIDCLoginProviders({ signal }),
  });
  const fromKiosk = (location.state as LocationState)?.origin === 'kiosk';
  // The mailed notification link needs no web permission: a code sign-in then opens a restricted session for that page.
  // The purpose is only sent on the email-code path; password and passkey sign-ins never open a restricted session.
  const forNotificationSettings = safeReturnPath(location.state as LocationState) === notificationSettingsPath;
  const [method, setMethod] = useState<'password' | 'email_code'>(forNotificationSettings ? 'email_code' : 'password');
  // Two small forms with local state: the sign-in page is part of the initial bundle, where a form library would cost
  // more than it saves. Errors appear on submit and clear as the field changes, as elsewhere in the app.
  const [credentials, setCredentials] = useState<LoginRequest>({ email: '', password: '' });
  const [credentialErrors, setCredentialErrors] = useState<Partial<Record<keyof LoginRequest, string>>>({});
  const emailRef = useRef<HTMLInputElement>(null);
  const [codeEmail, setCodeEmail] = useState('');
  const [codeEmailError, setCodeEmailError] = useState<string>();
  const [codeSentTo, setCodeSentTo] = useState<string>();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string>();
  const linkError = useEmailLinkSignIn({
    active: method === 'email_code' && Boolean(codeSentTo) && !secondFactor,
    purpose: forNotificationSettings ? 'notification_settings' : undefined,
    onSecondFactor: setSecondFactor,
  });
  const codeRef = useRef<HTMLInputElement>(null);
  const [staySignedIn, setStaySignedIn] = useState(staySignedInWanted);
  const [sceneFailed, setSceneFailed] = useState(false);
  const onSceneUnavailable = useCallback(() => setSceneFailed(true), []);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [playChoice, setPlayChoice] = useState<boolean | null>(null);
  const scenePlaying = playChoice ?? !reducedMotion;
  // An installation that chose its own sign-in background, or none, keeps it.
  const showScene =
    !sceneFailed &&
    typeof WebGL2RenderingContext !== 'undefined' &&
    branding.assets.authenticationBackgroundUrl === defaultPublicConfiguration.assets.authenticationBackgroundUrl;

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  if (currentUser.isPending) {
    return <FullPageLoading label="Loading" />;
  }

  if (currentUser.isSuccess) {
    return <Navigate to={safeReturnPath(location.state as LocationState)} replace />;
  }

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors: Partial<Record<keyof LoginRequest, string>> = {};
    if (!credentials.email.trim()) errors.email = 'Enter your email address.';
    if (!credentials.password) errors.password = 'Enter your password.';
    setCredentialErrors(errors);
    if (Object.keys(errors).length > 0) return;
    try {
      const pending = await loginMutation.mutateAsync(credentials);
      if (pending) {
        setSecondFactor(pending.methods);
        return;
      }
      void navigate(safeReturnPath(location.state as LocationState), { replace: true });
    } catch {
      // The generic inline error below intentionally avoids account enumeration.
    }
  };
  const sendCode = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const address = codeEmail.trim();
    if (!isEmailAddress(address)) {
      setCodeEmailError('Enter a valid email address.');
      return;
    }
    setCodeEmailError(undefined);
    try {
      await sendCodeMutation.mutateAsync(address);
    } catch {
      setCodeEmailError('We could not send the email. Try again in a moment.');
      return;
    }
    emailCodeMutation.reset();
    setCode('');
    setCodeError(undefined);
    setCodeSentTo(address);
    // The field only exists after this render.
    setTimeout(() => codeRef.current?.focus(), 0);
  };
  const submitCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!codeSentTo) return;
    if (!/^[0-9]{6}$/.test(code)) {
      setCodeError('Enter the six-digit code.');
      return;
    }
    setCodeError(undefined);
    try {
      const pending = await emailCodeMutation.mutateAsync({
        email: codeSentTo,
        code,
        ...(forNotificationSettings ? { purpose: 'notification_settings' as const } : {}),
      });
      if (pending) {
        setSecondFactor(pending.methods);
        return;
      }
      void navigate(safeReturnPath(location.state as LocationState), { replace: true });
    } catch {
      setCode('');
    }
  };

  const signInWithPasskey = async () => {
    setPasskeyBusy(true);
    setPasskeyError(null);
    try {
      const passkeys = await import('./mfa/passkeyLogin');
      try {
        await passkeys.signInWithPasskey();
        await queryClient.fetchQuery(currentUserQueryOptions());
        void navigate(safeReturnPath(location.state as LocationState), { replace: true });
      } catch (error) {
        setPasskeyError(passkeys.describeAuthenticationError(error));
      }
    } catch {
      setPasskeyError('Something went wrong. Try again.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const rateLimited =
    (loginMutation.error instanceof ApiError && loginMutation.error.status === 429) ||
    (emailCodeMutation.error instanceof ApiError && emailCodeMutation.error.status === 429);
  const loginError = loginMutation.isError || emailCodeMutation.isError || Boolean(linkError);
  // The server only answers this after the credentials were right, so naming the reason leaks nothing.
  const notPermitted =
    apiErrorCode(loginMutation.error) === 'web_sign_in_not_permitted' ||
    apiErrorCode(emailCodeMutation.error) === 'web_sign_in_not_permitted' ||
    apiErrorCode(linkError) === 'web_sign_in_not_permitted';

  return (
    <main className={showScene ? 'login-page login-page--scene' : 'login-page'}>
      <section className="login-page__form" aria-labelledby="login-title">
        <Stack gap={6}>
          {fromKiosk && <KioskReturn />}
          <div className="auth-card__heading">
            <div className="auth-card__brand">
              <BrandMark kind="logo" className="auth-card__logo" />
              <div className="auth-card__wordmark">
                <span>{branding.identity.legalOrganizationName}</span>
                <h1 id="login-title">{branding.identity.displayName}</h1>
              </div>
              {showScene && (
                <div className="login-page__scene-toggle">
                  <Button
                    kind="ghost"
                    hasIconOnly
                    renderIcon={scenePlaying ? PauseFilled : PlayFilledAlt}
                    iconDescription={scenePlaying ? 'Pause animation' : 'Play animation'}
                    tooltipPosition="left"
                    onClick={() => setPlayChoice(!scenePlaying)}
                  />
                </div>
              )}
            </div>
            {forNotificationSettings && (
              <p className="auth-card__subtitle">Sign in to manage your notification settings.</p>
            )}
          </div>

          {secondFactor ? (
            <Suspense fallback={<FullPageLoading label="Loading" />}>
              <SecondFactorStep
                methods={secondFactor}
                onRestart={() => setSecondFactor(null)}
                onDone={() => void navigate(safeReturnPath(location.state as LocationState), { replace: true })}
              />
            </Suspense>
          ) : (
            <>
              {loginError && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title={rateLimited ? 'Too many attempts' : 'Unable to sign in'}
                  subtitle={
                    rateLimited
                      ? 'Wait a moment before trying again.'
                      : notPermitted
                        ? 'This account may not sign in to the web application. Use the terminal at the makerspace instead.'
                        : emailCodeMutation.isError
                          ? 'The code is not correct or has expired.'
                          : 'The credentials are incorrect.'
                  }
                />
              )}

              {method === 'password' ? (
                <Form onSubmit={(event) => void onSubmit(event)}>
                  <Stack gap={6}>
                    <TextInput
                      id="login-email"
                      type="email"
                      autoComplete="username"
                      labelText="Email"
                      ref={emailRef}
                      value={credentials.email}
                      invalid={Boolean(credentialErrors.email)}
                      invalidText={credentialErrors.email}
                      onChange={(event) => {
                        setCredentials((current) => ({ ...current, email: event.target.value }));
                        setCredentialErrors((current) => ({ ...current, email: undefined }));
                      }}
                    />
                    <div className="auth-card__field-with-link">
                      <PasswordInput
                        id="login-password"
                        autoComplete="current-password"
                        labelText="Password"
                        value={credentials.password}
                        invalid={Boolean(credentialErrors.password)}
                        invalidText={credentialErrors.password}
                        onChange={(event) => {
                          setCredentials((current) => ({ ...current, password: event.target.value }));
                          setCredentialErrors((current) => ({ ...current, password: undefined }));
                        }}
                      />
                      <CarbonLink as={Link} to="/reset-password" size="sm" className="auth-card__field-link">
                        Forgot password?
                      </CarbonLink>
                    </div>
                    <Button
                      type="submit"
                      className="auth-card__wide-button"
                      renderIcon={ArrowRight}
                      disabled={loginMutation.isPending}
                    >
                      {loginMutation.isPending ? 'Signing in…' : 'Sign in'}
                    </Button>
                  </Stack>
                </Form>
              ) : (
                <Form noValidate onSubmit={(event) => void (codeSentTo ? submitCode(event) : sendCode(event))}>
                  <Stack gap={6}>
                    <TextInput
                      id="code-login-email"
                      type="email"
                      autoComplete="username"
                      labelText="Email"
                      helperText={
                        codeSentTo
                          ? `If this address can sign in by email, we sent a link to ${codeSentTo}. Open it on any device and keep this page open: it then signs you in.`
                          : undefined
                      }
                      readOnly={Boolean(codeSentTo)}
                      value={codeEmail}
                      invalid={Boolean(codeEmailError)}
                      invalidText={codeEmailError}
                      onChange={(event) => {
                        setCodeEmail(event.target.value);
                        setCodeEmailError(undefined);
                      }}
                    />
                    {codeSentTo ? (
                      <>
                        <TextInput
                          id="login-email-code"
                          ref={codeRef}
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={6}
                          autoComplete="one-time-code"
                          labelText="Code"
                          helperText="Or enter the code from the email."
                          value={code}
                          invalid={Boolean(codeError)}
                          invalidText={codeError}
                          onChange={(event) => {
                            setCode(event.target.value.replace(/\D/g, ''));
                            setCodeError(undefined);
                          }}
                        />
                        <Button
                          type="submit"
                          className="auth-card__wide-button"
                          renderIcon={ArrowRight}
                          disabled={emailCodeMutation.isPending}
                        >
                          {emailCodeMutation.isPending ? 'Signing in…' : 'Sign in with code'}
                        </Button>
                        <div className="button-cluster">
                          <Button
                            type="button"
                            kind="ghost"
                            size="sm"
                            disabled={sendCodeMutation.isPending}
                            onClick={() => void sendCode()}
                          >
                            Send a new email
                          </Button>
                          <Button
                            type="button"
                            kind="ghost"
                            size="sm"
                            onClick={() => {
                              setCodeSentTo(undefined);
                              setCode('');
                              emailCodeMutation.reset();
                            }}
                          >
                            Change email
                          </Button>
                        </div>
                      </>
                    ) : (
                      <Button
                        type="submit"
                        className="auth-card__wide-button"
                        renderIcon={ArrowRight}
                        disabled={sendCodeMutation.isPending}
                      >
                        {sendCodeMutation.isPending ? 'Sending…' : 'Email me a sign-in link'}
                      </Button>
                    )}
                  </Stack>
                </Form>
              )}

              {/* Shared devices never keep anybody signed in, and a mailed settings link opens a short session only. */}
              {!fromKiosk && !forNotificationSettings && (
                <Checkbox
                  id="login-stay-signed-in"
                  labelText="Stay signed in on this device"
                  helperText="Only on your own phone or computer."
                  checked={staySignedIn}
                  onChange={(_event, { checked }) => {
                    setStaySignedIn(checked);
                    wantStaySignedIn(checked);
                  }}
                />
              )}

              <section className="auth-card__alternatives" aria-labelledby="login-alternatives">
                <h2 id="login-alternatives" className="auth-card__section-label">
                  Alternative logins
                </h2>
                {passkeyError && (
                  <InlineNotification
                    kind="error"
                    lowContrast
                    hideCloseButton
                    title="Unable to sign in with a passkey"
                    subtitle={passkeyError}
                  />
                )}
                {method === 'password' ? (
                  <Button
                    kind="tertiary"
                    className="auth-card__wide-button"
                    renderIcon={Email}
                    onClick={() => {
                      setMethod('email_code');
                      if (!codeEmail && credentials.email.trim()) setCodeEmail(credentials.email.trim());
                    }}
                  >
                    Sign in by email
                  </Button>
                ) : (
                  <Button
                    kind="tertiary"
                    className="auth-card__wide-button"
                    renderIcon={Password}
                    onClick={() => setMethod('password')}
                  >
                    Sign in with password
                  </Button>
                )}
                {typeof window.PublicKeyCredential !== 'undefined' && (
                  <Button
                    kind="tertiary"
                    className="auth-card__wide-button"
                    renderIcon={FingerprintRecognition}
                    disabled={passkeyBusy}
                    onClick={() => void signInWithPasskey()}
                  >
                    Sign in with passkey
                  </Button>
                )}
                {oidcProviders.data?.items.map((provider) => (
                  <Button
                    key={provider.slug}
                    kind="tertiary"
                    className="auth-card__wide-button"
                    renderIcon={Login}
                    onClick={() => window.location.assign(getStartOIDCLoginUrl(provider.slug))}
                  >
                    Continue with {provider.displayName}
                  </Button>
                ))}
              </section>
            </>
          )}

          <div className="login-page__footer">
            <p className="auth-card__help">
              <strong>Need access?</strong> Accounts are provided by the {branding.identity.displayName} team.
            </p>
            <LegalLinks />
          </div>
        </Stack>
      </section>
      {showScene && (
        <div className="login-page__scene">
          <Suspense fallback={null}>
            <MachineScene playing={scenePlaying} onUnavailable={onSceneUnavailable} />
          </Suspense>
        </div>
      )}
    </main>
  );
}
