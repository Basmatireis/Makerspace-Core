import { useLocation } from 'react-router-dom';
import { LoadingSkeleton } from './LoadingSkeleton';
import { pagePlaceholder } from './pagePlaceholders';
import { PageShell } from './PageShell';

/**
 * A page of the application before its code or its first data has arrived: its title in the header at once, its shape
 * below. The page itself shows the same while it waits for its data, so nothing changes in between.
 */
export function PagePlaceholder({ label = 'Loading page' }: { label?: string }) {
  const { title, kind, breadcrumbs, tabs } = pagePlaceholder(useLocation().pathname);
  return (
    <PageShell
      title={title}
      breadcrumbs={breadcrumbs}
      tabs={
        tabs && (
          <div className="page-placeholder__tabs" aria-hidden="true">
            {tabs.map((tab, index) => (
              <span key={index}>
                <i>{tab}</i>
              </span>
            ))}
          </div>
        )
      }
      width={kind === 'page' ? 'standard' : 'wide'}
      className="page-placeholder"
    >
      <LoadingSkeleton kind={kind} label={label} />
    </PageShell>
  );
}
