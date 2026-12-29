import { useId, useState } from 'react';
import { Button, Tag } from '@carbon/react';
import { Add, Checkmark } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { Material, MaterialType } from '../../../api/generated/models';
import { formatDate } from '../../../app/dateTime';
import {
  detectedGrams,
  detectedSlotText,
  matchLabel,
  suggestArticle,
  waitingSpools,
  type WaitingSpool,
} from '../detectedSpools';
import { CustomerSpoolModal } from '../dialogs/CustomerSpoolModal';
import { materialTypesQuery } from '../inventoryQueries';
import { detectedSpoolTagsQuery, unregisteredSpoolsQuery } from '../queries';
import { useCan } from '../shared/useCan';
import { ColorSwatch, formatGrams } from './inventoryShared';
import { trayIdentityDisplay } from './spoolShared';

const waitingKey = ({ tag, used }: WaitingSpool) =>
  used?.id ?? `${tag?.machineId}:${tag?.unitExternalId}:${tag?.trayExternalId}`;

function DetectedRow({
  waiting,
  materials,
  types,
  onRegister,
  onCustomer,
}: {
  waiting: WaitingSpool;
  materials: readonly Material[];
  types: readonly MaterialType[];
  onRegister?: (waiting: WaitingSpool) => void;
  onCustomer?: (used: NonNullable<WaitingSpool['used']>) => void;
}) {
  const { used } = waiting;
  const nameId = useId();
  const tag = waiting.tag ?? waiting.used;
  if (!tag) return null;
  const loaded = waiting.tag;
  const identity = trayIdentityDisplay(tag);
  const suggestion = suggestArticle(tag, materials, types);
  const grams = loaded ? detectedGrams(loaded, Number(suggestion.article?.packageSize ?? 0)) : null;
  const reported = [tag.subBrand ?? tag.materialType ?? 'Unknown filament'];
  // The reported colour next to the suggestion, so that a similar article can be compared with it.
  const reportedColor = suggestion.colorHex && (
    <>
      <ColorSwatch hex={suggestion.colorHex} name={`${suggestion.colorHex} reported`} />
      <span className="mj-secondary">{suggestion.colorHex} reported</span>
    </>
  );
  return (
    <li className="inv-detected__row">
      <div>
        <span className="inv-detected__key">
          {loaded
            ? detectedSlotText(loaded)
            : `Last used ${[used?.machineName, used && formatDate(used.lastUsedAt)].filter(Boolean).join(' · ')}`}
        </span>
        <span className="inv-detected__value">
          <ColorSwatch hex={tag.colorHex ? `#${tag.colorHex}` : null} name="Reported colour" />
          <strong id={nameId}>{reported}</strong>
          {tag.colorHex && (
            <span className="mj-secondary">
              #{tag.colorHex}
              {suggestion.colorName ? ` ${suggestion.colorName}` : ''}
            </span>
          )}
        </span>
      </div>
      <div>
        {used ? (
          <>
            <span className="inv-detected__key">Used, not booked yet</span>
            <span className="inv-detected__value">
              {formatGrams(used.usedG)}
              <span className="mj-secondary">
                {used.runs.length === 1 ? used.runs[0].displayId : `${used.runs.length} prints`}
              </span>
            </span>
          </>
        ) : (
          <>
            <span className="inv-detected__key">Reported remaining</span>
            <span className="inv-detected__value">
              {loaded?.remainPercent == null ? 'Unknown' : `${loaded.remainPercent} %`}
              {grams != null && <span className="mj-secondary">≈ {formatGrams(grams)}</span>}
            </span>
          </>
        )}
      </div>
      <div>
        <span className="inv-detected__key">{identity?.label ?? 'RFID'}</span>
        <span className="inv-detected__value inv-mono inv-detected__id" title={identity?.value}>
          {identity?.value}
        </span>
      </div>
      <div>
        <span className="inv-detected__key">Suggested article</span>
        <span className="inv-detected__value">
          {suggestion.article && suggestion.match ? (
            <>
              <ColorSwatch hex={suggestion.article.colorHex} name={suggestion.article.colorName} />
              <span className="inv-ellipsis">{suggestion.article.name}</span>
              <Tag type={suggestion.match === 'same' ? 'green' : 'blue'} size="sm">
                {matchLabel[suggestion.match]}
              </Tag>
              {reportedColor}
            </>
          ) : (
            <>
              <Tag type="purple" size="sm">
                New article
              </Tag>
              <span className="mj-secondary inv-ellipsis">
                {suggestion.type
                  ? `${suggestion.type.name} ${suggestion.variant}`.trim()
                  : `No type ${tag.materialType ?? ''}`}
              </span>
              {reportedColor}
            </>
          )}
        </span>
      </div>
      <div className="inv-detected__actions">
        {onRegister && (
          <Button
            kind="secondary"
            size="sm"
            renderIcon={used ? Checkmark : Add}
            aria-describedby={nameId}
            onClick={() => onRegister(waiting)}
          >
            {used ? 'Confirm' : 'Register'}
          </Button>
        )}
        {used && onCustomer && (
          <Button kind="ghost" size="sm" aria-describedby={nameId} onClick={() => onCustomer(used)}>
            Not ours
          </Button>
        )}
      </div>
    </li>
  );
}

/**
 * Filament with an RFID tag that no active spool carries: loaded in a printer now, or used by prints already. Those
 * prints are booked once somebody confirms the spool. The article is suggested from what the printer reports. Hidden
 * without `machines.read`, while nothing is detected and when the request fails.
 */
export function DetectedSpoolsStrip({
  materials,
  onRegister,
}: {
  materials: readonly Material[];
  /** Offers Register or Confirm per row; pass it only to people who may register spools. */
  onRegister?: (waiting: WaitingSpool) => void;
}) {
  const can = useCan();
  const allowed = can('machines.read') && can('inventory.read');
  const query = useQuery({ ...detectedSpoolTagsQuery(), enabled: allowed, refetchInterval: 30_000 });
  const usedQuery = useQuery({
    ...unregisteredSpoolsQuery(),
    enabled: allowed && can('machine_jobs.read'),
    refetchInterval: 30_000,
  });
  const [customer, setCustomer] = useState<WaitingSpool['used']>();
  const types = useQuery({ ...materialTypesQuery(), enabled: allowed });
  const unregistered = waitingSpools(query.data?.items ?? [], usedQuery.data?.items ?? []);
  const usedCount = unregistered.filter((item) => item.used).length;
  if (!allowed || unregistered.length === 0) return null;
  const machines = [...new Set(unregistered.flatMap((item) => item.tag?.machineName ?? []))];
  return (
    <section className="inv-detected" aria-labelledby="inv-detected-title">
      <div className="inv-detected__head">
        <h2 id="inv-detected-title">Detected by printers, not registered</h2>
        <p>
          {usedCount > 0
            ? 'Prints used spools nobody registered yet. Check the suggested article and confirm; the prints are booked then.'
            : 'Filament whose RFID tag matches no spool. Register it to start tracking; the article is suggested.'}
        </p>
        {machines.length > 0 && <span className="mj-secondary">Live from {machines.join(' and ')}</span>}
      </div>
      <ul>
        {unregistered.map((waiting) => (
          <DetectedRow
            key={waitingKey(waiting)}
            waiting={waiting}
            materials={materials}
            types={types.data ?? []}
            onRegister={onRegister}
            onCustomer={can('filament_spools.manage') && can('machine_jobs.edit') ? setCustomer : undefined}
          />
        ))}
      </ul>
      {customer && <CustomerSpoolModal spool={customer} onClose={() => setCustomer(undefined)} />}
    </section>
  );
}
