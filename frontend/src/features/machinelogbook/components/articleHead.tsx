/* eslint-disable react-refresh/only-export-components -- the head pieces of the article pages belong together */
import type { ReactNode } from 'react';
import { Tag } from '@carbon/react';
import type { Material } from '../../../api/generated/models';
import { ColorSwatch, formatQuantity, isFilament, StockTag } from './inventoryShared';

/** Line 2 of a head: colour and manufacturer, separated by a middle dot. */
export function ArticleMeta({ material }: { material: Pick<Material, 'colorHex' | 'colorName' | 'manufacturer'> }) {
  const parts: ReactNode[] = [];
  if (material.colorHex || material.colorName)
    parts.push(
      <span key="colour" className="inv-meta-item">
        <ColorSwatch hex={material.colorHex} name={material.colorName} />
        {material.colorName || material.colorHex}
      </span>,
    );
  if (material.manufacturer) parts.push(<span key="maker">{material.manufacturer}</span>);
  if (parts.length === 0) return <span className="mj-secondary">No manufacturer</span>;
  return (
    <span className="inv-meta">
      {parts.flatMap((part, index) => (index === 0 ? [part] : [<span key={`dot-${index}`}>·</span>, part]))}
    </span>
  );
}

/** Tags of an article: stock state, spools and machine use. */
export function ArticleTags({ material, size = 'sm' }: { material: Material; size?: 'sm' | 'md' }) {
  return (
    <span className="inv-tags">
      {material.active ? (
        <StockTag state={material.stockState} size={size} />
      ) : (
        <Tag type="gray" size={size}>
          Inactive
        </Tag>
      )}
      {isFilament(material) && (
        <Tag type="blue" size={size}>
          Kept on spools
        </Tag>
      )}
      {material.machineUse && (
        <Tag type="outline" size={size}>
          Machine use
        </Tag>
      )}
    </span>
  );
}

/** Stock helper text: spools and loose stock for filament, packages for everything else. */
export function stockHelper(material: Material, spoolCount: number | undefined) {
  if (isFilament(material))
    return `${spoolCount === undefined ? 'On spools' : `${spoolCount} ${spoolCount === 1 ? 'spool' : 'spools'}`} · ${formatQuantity(material.unassignedQuantity, material.unit, material.countLabel)} loose`;
  const size = Number(material.packageSize ?? 0);
  if (size > 0)
    return `≈ ${Math.round((Number(material.quantity) / size) * 10) / 10} × ${formatQuantity(size, material.unit, material.countLabel)}`;
  return undefined;
}

export function minimumHelper(material: Material) {
  if (material.lowStockThreshold == null) return 'not set';
  const left = Number(material.quantity) - Number(material.lowStockThreshold);
  return left <= 0 ? 'at or below minimum' : `${formatQuantity(left, material.unit, material.countLabel)} above`;
}
