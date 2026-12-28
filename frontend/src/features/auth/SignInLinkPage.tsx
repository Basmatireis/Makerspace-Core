import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Button, InlineLoading, InlineNotification, Link as CarbonLink, Stack } from '@carbon/react';
import { ArrowLeft, ArrowRight } from '@carbon/icons-react';
import { Link, useNavigate } from 'react-router-dom';
import { approveEmailLogin, readEmailLoginLink } from '../../api/generated/authentication/authentication';
import type { EmailCodeLoginRequest, EmailLoginLink, SecondFactorMethod } from '../../api/generated/models';
import { ApiError, apiErrorCode } from '../../api/http-client';
import { useSecretMutation } from '../../api/use-secret-mutation';
import { formatTime } from '../../app/dateTime';
import { FullPageLoading } from '../../app/PageState';
import { usePageTitle } from '../branding/branding';
import { LegalLinks } from '../branding/LegalLinks';
import { AuthenticationBrand } from './AuthenticationBrand';
import { notificationSettingsPath, useEmailCodeLogin } from './auth';
import { useChallengeParameters } from './challengeParameters';
import { announceSignIn } from './signInChannel';

const SecondFactorStep = lazy(() =>
  import('./mfa/SecondFactorStep').then(({ SecondFactorStep }) => ({ default: SecondFactorStep })),
);

/**
 * Where the link of a sign-in mail ends. The browser that asked is signed in at once. On any other device the person first
 * confirms, which signs in the browser that asked: mail scanners open links too, and somebody else may have asked.
 */
export function SignInLinkPage() {
  usePageTitle('Sign in');
  const navigate = useNavigate();
  const params = useChallengeParameters();
  const [proof] = useState<EmailCodeLoginRequest>(() => ({
    email: params.get('email') ?? '',
    code: params.get('code') ?? '',
  }));
  const complete = Boolean(proof.email && proof.code);
  const [link, setLink] = useState<EmailLoginLink | null>(null);
  const [secondFactor, setSecondFactor] = useState<{ methods: readonly SecondFactorMethod[]; to: string } | null>(null);
  const lookup = useSecretMutation(readEmailLoginLink);
  const approve = useSecretMutation(approveEmailLogin);
  const login = useEmailCodeLogin();

  const enter = (to: string) => {
    announceSignIn();
    void navigate(to, { replace: true });
  };
  const signInHere = async () => {
    const attempt = async (request: EmailCodeLoginRequest, to: string) => {
      const pending = await login.mutateAsync(request);
      if (pending) setSecondFactor({ methods: pending.methods, to });
      else enter(to);
    };
    try {
      try {
        await attempt(proof, '/dashboard');
      } catch (error) {
        // Visitors may not use the app, only their notification settings.
        if (apiErrorCode(error) !== 'web_sign_in_not_permitted') throw error;
        await attempt({ ...proof, purpose: 'notification_settings' }, notificationSettingsPath);
      }
    } catch {
      /* shown below */
    }
  };
  const open = useEffectEvent(async () => {
    try {
      const found = await lookup.mutateAsync(proof);
      if (found.sameBrowser) await signInHere();
      else setLink(found);
    } catch {
      /* shown below */
    }
  });
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !complete) return;
    opened.current = true;
    void open();
  }, [complete]);

  const error = lookup.error ?? approve.error ?? login.error;
  const unusable = !complete || (error instanceof ApiError && error.status === 401);

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="sign-in-link-title">
        <Stack gap={7}>
          <div className="auth-card__heading">
            <AuthenticationBrand />
            <h1 id="sign-in-link-title" className="auth-card__title">
              {link?.waiting && !unusable && !approve.isSuccess && !secondFactor ? 'Was that you?' : 'Sign in'}
            </h1>
          </div>
          {secondFactor ? (
            <Suspense fallback={<FullPageLoading label="Loading" />}>
              <SecondFactorStep
                methods={secondFactor.methods}
                onRestart={() => void navigate('/login', { replace: true })}
                onDone={() => enter(secondFactor.to)}
              />
            </Suspense>
          ) : unusable ? (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="This link does not work"
              subtitle="It was used already, has expired, or a newer email replaced it. Ask for a new one."
            />
          ) : approve.isSuccess ? (
            <InlineNotification
              kind="success"
              lowContrast
              hideCloseButton
              title="Confirmed"
              subtitle="It continues there by itself. You can close this page."
            />
          ) : (
            <>
              {error && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title="That did not work"
                  subtitle="Check the connection and open the link again."
                />
              )}
              {!link && !error && <InlineLoading description="Signing in…" />}
              {link && (
                <Stack gap={6}>
                  {link.waiting && (
                    <>
                      <p>
                        At {formatTime(link.requestedAt)} someone asked to sign in with your email address, in{' '}
                        <strong>{link.device ?? 'another browser'}</strong>.
                      </p>
                      <p>
                        Only confirm if that was you and the address bar there says{' '}
                        <strong>{window.location.host}</strong>.
                      </p>
                      <Button
                        className="auth-card__wide-button"
                        renderIcon={ArrowRight}
                        disabled={approve.isPending || login.isPending}
                        onClick={() => void approve.mutateAsync(proof).catch(() => undefined)}
                      >
                        Yes, sign in there
                      </Button>
                    </>
                  )}
                  <Button
                    kind={link.waiting ? 'tertiary' : 'primary'}
                    className="auth-card__wide-button"
                    disabled={approve.isPending || login.isPending}
                    onClick={() => void signInHere()}
                  >
                    {link.waiting ? 'Sign in on this device instead' : 'Sign in on this device'}
                  </Button>
                </Stack>
              )}
            </>
          )}
          {!approve.isSuccess && (
            <CarbonLink as={Link} to="/login" renderIcon={ArrowLeft}>
              Back to sign in
            </CarbonLink>
          )}
          <LegalLinks className="auth-card__legal" />
        </Stack>
      </section>
    </main>
  );
}
