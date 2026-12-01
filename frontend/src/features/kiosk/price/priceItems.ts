import type { TerminalPriceCatalogue } from '../../../api/generated/models';
import { articleUnitLabel } from '../../machinelogbook/units';

/** One priced thing: an hour on a machine or one unit of an inventory article. */
export interface PriceItem {
  id: string;
  kind: 'machine' | 'material';
  name: string;
  /** The article's category, or the machine's process. */
  group: string;
  /** What the price is per: "h", "g", "m²", a count label. */
  unit: string;
  /** Rate per unit by pricing group id; a group without a rate has no entry. */
  rates: ReadonlyMap<string, number>;
  hex: string | null;
  processIds: string[];
  /** Whole numbers only (pieces) or a decimal comma too. */
  decimal: boolean;
  /** What the calculator starts with. */
  defaultAmount: string;
}

export function priceItems(catalogue: TerminalPriceCatalogue): PriceItem[] {
  const rates = (list: { groupId: string; rate: string }[]) =>
    new Map(list.map((entry) => [entry.groupId, Number(entry.rate)] as const));
  const processName = new Map(catalogue.processes.map((process) => [process.id, process.name]));
  return [
    ...catalogue.machines.map((machine): PriceItem => ({
      id: machine.id,
      kind: 'machine',
      name: machine.name,
      group: processName.get(machine.processId) ?? '',
      unit: 'h',
      rates: rates(machine.rates),
      hex: null,
      processIds: [machine.processId],
      decimal: true,
      defaultAmount: '1',
    })),
    ...catalogue.materials.map((material): PriceItem => ({
      id: material.id,
      kind: 'material',
      name: material.name,
      group: material.category,
      unit: articleUnitLabel(material.unit, material.countLabel),
      rates: rates(material.rates),
      hex: material.colorHex,
      processIds: material.processIds,
      decimal: material.unit !== 'piece',
      defaultAmount: material.unit === 'g' ? '100' : '1',
    })),
  ];
}

const rateFormat = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 3 });
const totalFormat = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });

/** "€0.05 – €0.08 / g" over the groups that price the item, or one price when they agree. */
export function rateRange(item: PriceItem) {
  const values = [...item.rates.values()];
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high
    ? `${rateFormat.format(low)} / ${item.unit}`
    : `${rateFormat.format(low)} – ${rateFormat.format(high)} / ${item.unit}`;
}

export const formatTotal = (euros: number) => totalFormat.format(euros);

/** The typed amount ("1,5") as a number; anything unreadable counts as zero. */
export const amountValue = (digits: string) => Number(digits.replace(',', '.')) || 0;
