import { SkeletonText } from '@carbon/react';
import { useCurrentUser } from '../features/auth/auth';
import { hasPermission } from '../features/auth/permissions';
import { useLoadingState } from './loadingState';

/**
 * - `lines`: some text, inside a card, panel, dialog or section
 * - `table`: table rows; `list`: the same with its toolbar; `list-panel`: with the detail panel beside it
 * - `detail`: the facts of one record and a table below
 * - `page`: a form or an article
 * - `cards`: a grid of pictures
 */
export type LoadingSkeletonKind = 'lines' | 'table' | 'list' | 'list-panel' | 'detail' | 'page' | 'cards' | 'dashboard';

const WIDTHS = ['70%', '55%', '80%', '45%', '65%', '75%', '50%', '60%'];
const widthAt = (row: number, column: number) => WIDTHS[(row * 3 + column * 5) % WIDTHS.length];

const Bar = ({ width }: { width: string }) => <SkeletonText width={width} className="skeleton-bar" />;

function Rows({ toolbar = false, rows = 8 }: { toolbar?: boolean; rows?: number }) {
  return (
    <div className="skeleton-tile">
      {toolbar && (
        <div className="skeleton-toolbar">
          <Bar width="9rem" />
        </div>
      )}
      <div className="skeleton-row skeleton-row--head">
        {[0, 1, 2, 3].map((column) => (
          <Bar key={column} width="4rem" />
        ))}
      </div>
      <div className="skeleton-rows">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="skeleton-row">
            {[0, 1, 2, 3].map((column) => (
              <Bar key={column} width={widthAt(row, column)} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const Tile = ({ lines }: { lines: number }) => (
  <div className="skeleton-tile skeleton-tile--padded">
    <Bar width="1.25rem" />
    <Bar width="45%" />
    {WIDTHS.slice(0, lines).map((width, index) => (
      <Bar key={index} width={width} />
    ))}
  </div>
);

/** Same grid as the dashboard: the wide column is the pinboard, which not everybody has. */
function DashboardSkeleton() {
  if (!hasPermission(useCurrentUser(), 'working_groups.read'))
    return (
      <div className="skeleton-tiles skeleton-tiles--wide">
        {[5, 5, 5, 8, 8, 8].map((lines, index) => (
          <Tile key={index} lines={lines} />
        ))}
      </div>
    );
  return (
    <div className="skeleton-stack">
      <div className="skeleton-columns">
        <div className="skeleton-tiles">
          {[0, 1, 2, 3].map((tile) => (
            <Tile key={tile} lines={5} />
          ))}
        </div>
        <Tile lines={5} />
      </div>
      <div className="skeleton-columns">
        <Tile lines={5} />
        <div className="skeleton-stack">
          <Tile lines={5} />
          <Tile lines={3} />
        </div>
      </div>
    </div>
  );
}

function Shape({ kind }: { kind: LoadingSkeletonKind }) {
  switch (kind) {
    case 'lines':
      return <SkeletonText paragraph lineCount={4} />;
    case 'table':
      return <Rows />;
    case 'list':
      return <Rows toolbar />;
    case 'list-panel':
      return (
        <div className="skeleton-with-panel">
          <Rows toolbar />
          <Tile lines={2} />
        </div>
      );
    case 'detail':
      return (
        <div className="skeleton-stack">
          <div className="skeleton-tiles">
            {[0, 1, 2, 3, 4].map((tile) => (
              <Tile key={tile} lines={1} />
            ))}
          </div>
          <Rows toolbar rows={4} />
        </div>
      );
    case 'page':
      return <Tile lines={7} />;
    case 'cards':
      return (
        <div className="skeleton-tiles skeleton-tiles--wide">
          {[0, 1, 2, 3, 4, 5].map((tile) => (
            <Tile key={tile} lines={8} />
          ))}
        </div>
      );
    case 'dashboard':
      return <DashboardSkeleton />;
  }
}

/** Grey shapes in place of content that is loading, with `label` for screen readers. */
export function LoadingSkeleton({ kind = 'lines', label }: { kind?: LoadingSkeletonKind; label: string }) {
  const immediate = useLoadingState();
  return (
    <div role="status" className={immediate ? undefined : 'page-state--delayed'} data-page-loading>
      <span className="cds--visually-hidden">{label}</span>
      <div aria-hidden="true">
        <Shape kind={kind} />
      </div>
    </div>
  );
}

/** Rows for a table whose toolbar and head are there already: `columns` holds the class name of each column. */
export function TableRowsSkeleton({ columns, rows = 8 }: { columns: (string | undefined)[]; rows?: number }) {
  useLoadingState();
  return Array.from({ length: rows }, (_, row) => (
    <tr key={row} aria-hidden="true" data-page-loading style={{ opacity: 1 - row / rows }}>
      {columns.map((className, column) => (
        <td key={column} className={className}>
          <Bar width={widthAt(row, column)} />
        </td>
      ))}
    </tr>
  ));
}
