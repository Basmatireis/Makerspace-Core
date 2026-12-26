import type { PdfTemplateExport } from '../../api/generated/models';

export const EXPORT_LABELS: Record<PdfTemplateExport, string> = {
  wiref: 'wiRef invoice request',
  cashbook: 'Cashbook (Kassabuch)',
  receipt: 'Order receipt',
  projektantrag: 'Cost plan (attached to a Projektantrag)',
};

export const EXPORT_KINDS = Object.keys(EXPORT_LABELS) as PdfTemplateExport[];
