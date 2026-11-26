import {
  Button,
  ContentSwitcher,
  Search,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { useState } from 'react';
import { fuzzyScore } from '../../app/fuzzy';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import { AmountPad } from './AmountPad';
import { catalog, jobMachines, pricingGroups } from './mockData';
import type { Nav } from './screens';

/** One priced thing: an hour on a machine or a unit of an inventory article. */
interface PriceItem {
  id: string;
  kind: 'machine' | 'material';
  name: string;
  group: string;
  unit: string;
  /** Students price per unit. */
  rate: number;
  hex?: string;
  decimal: boolean;
  /** What the calculator starts with. */
  defaultAmount: string;
}

const items: PriceItem[] = [
  ...jobMachines.map((machine) => ({
    id: `m-${machine.name}`,
    kind: 'machine' as const,
    name: machine.name,
    group: machine.process,
    unit: 'h',
    rate: machine.rate,
    decimal: true,
    defaultAmount: '1',
  })),
  ...catalog.map((item) => ({
    id: item.id,
    kind: 'material' as const,
    name: item.name,
    group: item.category,
    unit: item.unit,
    rate: item.rate,
    hex: item.hex,
    decimal: item.unit !== 'piece',
    defaultAmount: item.unit === 'g' ? '100' : '1',
  })),
];

const euro = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 3 });
const euroTotal = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });

function range(item: PriceItem) {
  const rates = pricingGroups.map((group) => item.rate * group.factor);
  const low = Math.min(...rates);
  const high = Math.max(...rates);
  return low === high
    ? `${euro.format(low)} / ${item.unit}`
    : `${euro.format(low)} – ${euro.format(high)} / ${item.unit}`;
}

/**
 * Price lookup without signing in, as a catalogue with a calculator: machine time and everything in the inventory in
 * one searchable table with the price range per unit, and beside it the chosen item with a number pad for the amount
 * and the total for every pricing group.
 */
export function PriceLookup({ nav }: { nav: Nav }) {
  useIdleCountdown(nav.home);
  const [kind, setKind] = useState<'machine' | 'material'>('material');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const visible = items
    .filter((item) => item.kind === kind)
    .map((item) => ({ item, score: fuzzyScore(query, `${item.name} ${item.group}`) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
  const selected = items.find((item) => item.id === selectedId) ?? null;
  const quantity = Number(amount.replace(',', '.')) || 0;

  function choose(item: PriceItem) {
    setSelectedId(item.id);
    setAmount(item.defaultAmount);
  }

  return (
    <div className="proto-page proto-pricelookup">
      <div className="proto-page__head">
        <h1 className="tablet-identify__title">What does it cost?</h1>
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={nav.home}>
          Back
        </Button>
      </div>

      <div className="proto-pricelookup__grid">
        <div className="proto-pricelookup__list">
          <ContentSwitcher
            size="lg"
            selectedIndex={kind === 'material' ? 0 : 1}
            onChange={({ name }) => {
              setKind(name === 'machine' ? 'machine' : 'material');
              setQuery('');
            }}
          >
            <Switch name="material" text="Materials & articles" />
            <Switch name="machine" text="Machine time" />
          </ContentSwitcher>
          <Search
            id="price-search"
            size="lg"
            labelText="Search"
            placeholder={kind === 'material' ? 'Search material, colour or category' : 'Search machine or process'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <TableContainer>
            <Table size="lg" aria-label={kind === 'material' ? 'Inventory prices' : 'Machine time prices'}>
              <TableHead>
                <TableRow>
                  <TableHeader>{kind === 'material' ? 'Article' : 'Machine'}</TableHeader>
                  <TableHeader>{kind === 'material' ? 'Category' : 'Process'}</TableHeader>
                  <TableHeader>Price</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {visible.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3}>Nothing found.</TableCell>
                  </TableRow>
                )}
                {visible.map((item) => (
                  <TableRow
                    key={item.id}
                    isSelected={item.id === selectedId}
                    className="mj-row-clickable"
                    onClick={() => choose(item)}
                  >
                    <TableCell>
                      <span className="mj-inline">
                        {item.hex && (
                          <span className="mj-swatch" style={{ backgroundColor: item.hex }} aria-hidden="true" />
                        )}
                        <span>{item.name}</span>
                      </span>
                    </TableCell>
                    <TableCell className="mj-secondary">{item.group}</TableCell>
                    <TableCell className="jobs-picker__nowrap">{range(item)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </div>

        <aside className="proto-pricelookup__calc" aria-label="Price calculator">
          {selected ? (
            <>
              <div>
                <p className="proto-slotcard__label">{selected.group}</p>
                <p className="proto-pricelookup__name">
                  {selected.hex && (
                    <span className="mj-swatch" style={{ backgroundColor: selected.hex }} aria-hidden="true" />
                  )}
                  {selected.name}
                </p>
              </div>
              <div className="proto-pricelookup__calcbody">
                <dl className="proto-pricelookup__totals">
                  {pricingGroups.map((group) => (
                    <div key={group.name} className="proto-pricelookup__total">
                      <dt>{group.name}</dt>
                      <dd>{euroTotal.format(selected.rate * group.factor * quantity)}</dd>
                    </div>
                  ))}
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
            <p className="tablet-home__lead proto-pricelookup__empty">Tap a row to work out the price for an amount.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
