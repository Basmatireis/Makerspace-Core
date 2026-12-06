import {
  Button,
  ContentSwitcher,
  DataTableSkeleton,
  InlineNotification,
  Search,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableSelectRow,
} from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getTerminalPriceCatalogue } from '../../../api/generated/attendance/attendance';
import { FuzzySelectField } from '../../../app/components/FuzzyComboBox';
import { fuzzyScore } from '../../../app/fuzzy';
import { IdleNotice } from '../components/IdleNotice';
import { useIdleCountdown } from '../components/useIdleCountdown';
import { AmountPad } from '../staff/AmountPad';
import { amountValue, formatTotal, priceItems, rateRange, type PriceItem } from './priceItems';
import './priceLookup.scss';

type Kind = PriceItem['kind'];

/**
 * Price lookup at the tablet, open to everybody: machine time and everything in the inventory as one searchable
 * catalogue with the price range per unit, and beside it the chosen item with a number pad for the amount and the
 * total for every pricing group. Only the device credential is needed; it never shows stock or costs.
 */
export default function PriceLookup({ onBack, resetSeconds }: { onBack: () => void; resetSeconds?: number }) {
  const idleLeft = useIdleCountdown(onBack, resetSeconds);
  const catalogue = useQuery({
    queryKey: ['kiosk', 'price-catalogue'],
    queryFn: ({ signal }) => getTerminalPriceCatalogue({ signal }),
    // Rates change rarely; a fresh visit to the lookup asks again.
    staleTime: 30_000,
  });
  const items = catalogue.data ? priceItems(catalogue.data) : [];
  const groups = catalogue.data?.groups ?? [];

  const [kind, setKind] = useState<Kind>('material');
  const [query, setQuery] = useState('');
  const [process, setProcess] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');

  const ofKind = items.filter((item) => item.kind === kind);
  const processNames = new Map((catalogue.data?.processes ?? []).map((entry) => [entry.id, entry.name]));
  const processOptions = [...new Set(ofKind.flatMap((item) => item.processIds))]
    .map((id) => ({ id, label: processNames.get(id) ?? '' }))
    .filter((option) => option.label)
    .sort((a, b) => a.label.localeCompare(b.label));
  // The materials on offer follow the chosen process.
  const inProcess = ofKind.filter((item) => !process || item.processIds.includes(process));
  const categoryOptions = [...new Set(inProcess.map((item) => item.group))]
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ id: name, label: name }));
  const visible = inProcess
    .filter((item) => kind === 'machine' || !category || item.group === category)
    .map((item) => ({ item, score: fuzzyScore(query, `${item.name} ${item.group}`) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
  const selected = items.find((item) => item.id === selectedId) ?? null;
  const quantity = amountValue(amount);

  function choose(item: PriceItem) {
    setSelectedId(item.id);
    setAmount(item.defaultAmount);
  }

  return (
    <div className="kiosk-price">
      <div className="kiosk-price__head">
        <h1 className="kiosk-price__title">What does it cost?</h1>
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={onBack}>
          Back
        </Button>
      </div>

      <div className="kiosk-price__grid">
        <div className="kiosk-price__list">
          <ContentSwitcher
            size="lg"
            selectedIndex={kind === 'material' ? 0 : 1}
            onChange={({ name }) => {
              setKind(name === 'machine' ? 'machine' : 'material');
              setQuery('');
              setProcess(null);
              setCategory(null);
              setSelectedId(null);
            }}
          >
            <Switch name="material" text="Materials & articles" />
            <Switch name="machine" text="Machine time" />
          </ContentSwitcher>
          <div className="kiosk-price__filters">
            <Search
              id="kiosk-price-search"
              size="lg"
              labelText="Search"
              placeholder={kind === 'material' ? 'Search material, colour or category' : 'Search machine or process'}
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <FuzzySelectField
              id="kiosk-price-process"
              titleText="Process"
              placeholder="All processes"
              size="lg"
              options={processOptions}
              value={process}
              onChange={(value) => {
                setProcess(value);
                setCategory(null);
              }}
            />
            {kind === 'material' && (
              <FuzzySelectField
                id="kiosk-price-category"
                titleText="Material"
                placeholder="All materials"
                size="lg"
                options={categoryOptions}
                value={category}
                onChange={setCategory}
              />
            )}
          </div>
          {catalogue.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Prices could not be loaded."
              subtitle="Ask a supervisor, or try again in a moment."
            />
          )}
          {catalogue.isPending ? (
            <DataTableSkeleton
              aria-label="Loading prices"
              columnCount={4}
              rowCount={6}
              showHeader={false}
              showToolbar={false}
              zebra={false}
            />
          ) : catalogue.isError ? null : (
            <TableContainer>
              <Table size="lg" aria-label={kind === 'material' ? 'Inventory prices' : 'Machine time prices'}>
                <TableHead>
                  <TableRow>
                    <TableHeader aria-label="Select" />
                    <TableHeader>{kind === 'material' ? 'Article' : 'Machine'}</TableHeader>
                    <TableHeader>{kind === 'material' ? 'Category' : 'Process'}</TableHeader>
                    <TableHeader>Price</TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {catalogue.isSuccess && visible.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4}>Nothing found.</TableCell>
                    </TableRow>
                  )}
                  {visible.map((item) => (
                    <TableRow
                      key={item.id}
                      isSelected={item.id === selectedId}
                      className="kiosk-price__row"
                      onClick={() => choose(item)}
                    >
                      <TableSelectRow
                        radio
                        id={`kiosk-price-${item.id}`}
                        name="kiosk-price-item"
                        checked={item.id === selectedId}
                        ariaLabel={`Select ${item.name}`}
                        onSelect={() => choose(item)}
                      />
                      <TableCell>
                        <span className="kiosk-price__name">
                          {item.hex && (
                            <span
                              className="kiosk-price__swatch"
                              style={{ backgroundColor: item.hex }}
                              aria-hidden="true"
                            />
                          )}
                          {item.name}
                        </span>
                      </TableCell>
                      <TableCell className="kiosk-price__secondary">{item.group}</TableCell>
                      <TableCell className="kiosk-price__nowrap">{rateRange(item)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </div>

        <aside className="kiosk-price__calc" aria-label="Price calculator">
          {selected ? (
            <>
              <div>
                <p className="kiosk-price__category">{selected.group}</p>
                <p className="kiosk-price__chosen">
                  {selected.hex && (
                    <span
                      className="kiosk-price__swatch"
                      style={{ backgroundColor: selected.hex }}
                      aria-hidden="true"
                    />
                  )}
                  {selected.name}
                </p>
              </div>
              <div className="kiosk-price__calcbody">
                <dl className="kiosk-price__totals">
                  {groups.map((group) => {
                    const rate = selected.rates.get(group.id);
                    return (
                      <div key={group.id} className="kiosk-price__total">
                        <dt>{group.name}</dt>
                        <dd>{rate === undefined ? 'No price' : formatTotal(rate * quantity)}</dd>
                      </div>
                    );
                  })}
                </dl>
                <AmountPad
                  key={selected.id}
                  startsFresh
                  label={selected.kind === 'machine' ? 'Hours' : 'Amount'}
                  digits={amount}
                  unit={selected.unit}
                  decimal={selected.decimal}
                  onChange={setAmount}
                />
              </div>
              <p className="cds--form__helper-text">
                Which group applies depends on your role. Ask a supervisor if unsure.
              </p>
            </>
          ) : (
            <p className="kiosk-price__empty">Tap a row to work out the price for an amount.</p>
          )}
        </aside>
      </div>
      <IdleNotice left={idleLeft} />
    </div>
  );
}
