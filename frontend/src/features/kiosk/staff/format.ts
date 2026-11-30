import type { TerminalStaffMaterial } from '../../../api/generated/models';
import { formatQuantity } from '../../machinelogbook/shared/format';
import { articleUnitLabel } from '../../machinelogbook/units';

export const dateTime = (value: string | Date) =>
  new Date(value).toLocaleString([], { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

export const clockTime = (value: string | Date) =>
  new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const runtime = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
};

export function stockText(material: Pick<TerminalStaffMaterial, 'quantity' | 'unit' | 'countLabel'>) {
  return `${formatQuantity(material.quantity)} ${articleUnitLabel(material.unit, material.countLabel)}`;
}
