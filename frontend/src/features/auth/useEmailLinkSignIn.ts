import { useEffect, useEffectEvent, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { finishEmailLogin } from '../../api/generated/authentication/authentication';
import type { SecondFactorMethod, SessionRestriction } from '../../api/generated/models';
import { ApiError } from '../../api/http-client';
import { currentUserQueryOptions } from './auth';
import { onSignIn } from './signInChannel';

const interval = 3000;

/**
 * While `active`, signs this browser in as soon as the link it asked for was confirmed, on whatever device. The secret of
 * the request is in an HttpOnly cookie. Returns the error that ended the waiting, if any.
 */
export function useEmailLinkSignIn({
  active,
  purpose,
  onSecondFactor,
}: {
  active: boolean;
  purpose?: SessionRestriction;
  onSecondFactor: (methods: readonly SecondFactorMethod[]) => void;
}): unknown {
  const queryClient = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  // The sign-in page leaves by itself once the current user is known.
  const loadUser = useEffectEvent(() => void queryClient.fetchQuery(currentUserQueryOptions()).catch(() => undefined));
  /** Whether to go on asking. */
  const ask = useEffectEvent(async (): Promise<boolean> => {
    try {
      const answer = await finishEmailLogin(purpose ? { purpose } : {});
      if (answer && 'waiting' in answer) return answer.waiting;
      if (answer) onSecondFactor(answer.methods);
      else loadUser();
      return false;
    } catch (problem) {
      // Without a connection it goes on; a refusal is final.
      if (!(problem instanceof ApiError) || problem.status >= 500) return true;
      setError(problem);
      return false;
    }
  });

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let busy = false;
    const tick = async () => {
      if (stopped || busy) return;
      busy = true;
      const goOn = await ask();
      busy = false;
      if (!goOn) stop();
    };
    const timer = window.setInterval(() => void tick(), interval);
    // Browsers slow pages in the background down.
    const onVisible = () => {
      if (!document.hidden) void tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    const forget = onSignIn(() => loadUser());
    const stop = () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    return () => {
      stop();
      forget();
      setError(null);
    };
  }, [active]);

  return error;
}
