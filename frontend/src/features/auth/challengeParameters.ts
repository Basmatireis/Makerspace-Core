import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

// Emailed links carry the email address and one-time code in the URL fragment so they never reach
// server logs. The fragment is captured once and removed from the address bar and history entry.
export function useChallengeParameters() {
  const [query] = useSearchParams();
  const [fragment] = useState(() => new URLSearchParams(window.location.hash.replace(/^#/, '')));
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }, []);
  return {
    get(name: string) {
      return fragment.get(name) ?? query.get(name);
    },
  };
}
