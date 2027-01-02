import { useState } from 'react';
import {
  Checkbox,
  CheckboxGroup,
  InlineNotification,
  Modal,
  RadioTile,
  Select,
  SelectItem,
  Stack,
  TileGroup,
} from '@carbon/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getGetPriceListPdfUrl, getPriceListPdf } from '../../../api/generated/pricing/pricing';
import type { GetPriceListPdfParams, PriceListLanguage, PriceListLayout } from '../../../api/generated/models';
import { PdfPages } from '../../../app/pdf/PdfPages';
import { saveBlob } from '../../configtransfer/helpers';
import { pricingQuery } from '../queries';
import './priceList.scss';

const LAYOUTS: { value: PriceListLayout; label: string; help: string; groups: number }[] = [
  { value: 'notice', label: 'Notice', help: 'A4 for the wall, one line per material', groups: 3 },
  { value: 'full', label: 'Full list', help: 'Every article with its number', groups: 5 },
];
const NAMED = 3;

/** Downloads the price list as PDF. The preview is the very file the server makes. */
export function PriceListModal({ unpriced, onClose }: { unpriced: readonly string[]; onClose: () => void }) {
  const pricing = useQuery(pricingQuery());
  const [layout, setLayout] = useState<PriceListLayout>('notice');
  const [language, setLanguage] = useState<PriceListLanguage>('de');
  // What was ticked, per layout; until then the notice shows the normal price and the list every group it has room for.
  const [ticked, setTicked] = useState<Partial<Record<PriceListLayout, string[]>>>({});
  const active = (pricing.data?.items ?? []).filter((group) => group.active);
  const groups = [...active.filter((group) => group.isDefault), ...active.filter((group) => !group.isDefault)];
  const room = LAYOUTS.find((item) => item.value === layout)!.groups;
  const chosen = ticked[layout] ?? groups.slice(0, layout === 'notice' ? 1 : room).map((group) => group.id as string);
  const params: GetPriceListPdfParams = { layout, language, groupIds: chosen };
  const download = useMutation({
    mutationFn: () => getPriceListPdf(params),
    onSuccess: (blob) => {
      const today = new Date().toLocaleDateString('sv');
      saveBlob(blob, layout === 'notice' ? `price-list-notice-${today}.pdf` : `price-list-${today}.pdf`);
      onClose();
    },
  });
  const toggle = (id: string, on: boolean) =>
    setTicked({
      ...ticked,
      [layout]: groups
        .map((group) => group.id as string)
        .filter((other) => (other === id ? on : chosen.includes(other))),
    });
  const more = unpriced.length - NAMED;

  return (
    <Modal
      open
      size="lg"
      className="price-list"
      modalLabel="Inventory"
      modalHeading="Price list as PDF"
      primaryButtonText={download.isPending ? 'Preparing…' : 'Download PDF'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={download.isPending || chosen.length === 0}
      onRequestClose={() => {
        if (!download.isPending) onClose();
      }}
      onRequestSubmit={() => download.mutate()}
    >
      <div className="price-list__body">
        <Stack gap={6}>
          <TileGroup
            legend="Layout"
            name="price-list-layout"
            valueSelected={layout}
            onChange={(value) => {
              download.reset();
              setLayout(value as PriceListLayout);
            }}
          >
            {LAYOUTS.map((item) => (
              <RadioTile key={item.value} id={`price-list-${item.value}`} value={item.value}>
                <strong>{item.label}</strong>
                <span className="price-list__help">{item.help}</span>
              </RadioTile>
            ))}
          </TileGroup>
          <CheckboxGroup
            legendText="Prices for"
            helperText={groups.length > room ? `Up to ${room} groups fit side by side.` : undefined}
          >
            {groups.map((group) => {
              const on = chosen.includes(group.id);
              return (
                <Checkbox
                  key={group.id}
                  id={`price-list-${group.id}`}
                  labelText={group.isDefault ? `${group.name} (normal price)` : group.name}
                  checked={on}
                  // At least one stays, and no more than there is room for.
                  readOnly={on && chosen.length === 1}
                  disabled={!on && chosen.length >= room}
                  onChange={(_event, { checked }) => toggle(group.id, checked)}
                />
              );
            })}
          </CheckboxGroup>
          <Select
            id="price-list-language"
            labelText="Language"
            value={language}
            onChange={(event) => setLanguage(event.target.value as PriceListLanguage)}
          >
            <SelectItem value="de" text="German" />
            <SelectItem value="en" text="English" />
          </Select>
          {unpriced.length > 0 && (
            <InlineNotification
              kind="warning"
              lowContrast
              hideCloseButton
              title={
                unpriced.length === 1
                  ? '1 article has no normal price.'
                  : `${unpriced.length} articles have no normal price.`
              }
              subtitle={`Articles without a price in the chosen groups are left out. No normal price: ${unpriced.slice(0, NAMED).join(', ')}${more > 0 ? ` and ${more} more` : ''}`}
            />
          )}
          {(download.isError || pricing.isError) && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title={
                pricing.isError ? 'The price groups could not be loaded.' : 'The price list could not be downloaded.'
              }
              subtitle="Try again in a moment."
            />
          )}
        </Stack>
        {/* The pages scroll by themselves, so the choices stay in sight. */}
        <div className="price-list__preview" role="region" aria-label="Preview" tabIndex={0}>
          {chosen.length > 0 && <PdfPages url={getGetPriceListPdfUrl(params)} name="preview" />}
        </div>
      </div>
    </Modal>
  );
}
