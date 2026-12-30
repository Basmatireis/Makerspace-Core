import { useSlowLoading } from './loadingState';

const TEXT = {
  slow: 'Still loading. The connection seems to be slow.',
  offline: 'You are offline. Loading goes on once you are connected again.',
};

/** Says that loading goes on when it takes long. It lies over the page, so nothing moves. */
export function SlowLoadingHint() {
  const reason = useSlowLoading();
  return (
    <div role="status" className="slow-loading">
      {reason && <p>{TEXT[reason]}</p>}
    </div>
  );
}
