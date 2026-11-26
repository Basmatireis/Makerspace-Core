import {
  Button,
  ContentSwitcher,
  DataTable,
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
  TextInput,
} from '@carbon/react';
import { useState, type MouseEvent } from 'react';
import { FuzzySelectField } from '../../app/components/FuzzyComboBox';
import { fuzzyScore } from '../../app/fuzzy';
import { catalog, type CatalogItem } from './mockData';
import { priceRange, stockText, type PickedMaterial } from './materials';
import '../../features/machinelogbook/shared/shared.scss';
import '../../features/machinelogbook/styles/machines.scss';
import '../../features/machinelogbook/jobs/jobs.scss';

const headers = [
  { key: 'category', header: 'Category' },
  { key: 'name', header: 'Name' },
  { key: 'manufacturer', header: 'Manufacturer' },
  { key: 'stock', header: 'Stock' },
  { key: 'location', header: 'Location' },
  { key: 'price', header: 'Price' },
  { key: 'unit', header: 'Unit' },
];

/**
 * The app's material picker (MaterialPickerModal's body) on mocked inventory, shown inline on the tablet: search and
 * category, the articles with stock, location, price range and unit, and, unless `sale`, a block for the
 * recipient's own material. `process` limits the list to the articles that process uses; `sale` lists every article.
 */
export function MaterialPicker({
  process,
  sale = false,
  allowOwn = !sale,
  hideUnit = false,
  initialCategory = null,
  selectedId,
  onPick,
}: {
  process?: string;
  sale?: boolean;
  /** Offer the recipient's own material block; by default everywhere except selling. */
  allowOwn?: boolean;
  /** Leave out the unit column where space is short (the price already names the unit). */
  hideUnit?: boolean;
  /** Category to start with, e.g. the material the printer reports. */
  initialCategory?: string | null;
  selectedId?: string;
  onPick: (picked: PickedMaterial) => void;
}) {
  // Own material sits behind a switch at the top, so it is one tap away however long the stock list is.
  const [source, setSource] = useState<'stock' | 'own'>('stock');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(initialCategory);
  const [ownLabel, setOwnLabel] = useState('');
  const [ownType, setOwnType] = useState<string | null>(null);
  const articles = sale ? catalog : catalog.filter((item) => !process || item.processes.includes(process));
  const noun = sale ? 'article' : 'material';
  const categories = [...new Set(articles.map((item) => item.category))].map((name) => ({ id: name, label: name }));
  const visible = articles
    .filter((item) => !category || item.category === category)
    .map((item) => ({
      item,
      score: fuzzyScore(
        search,
        [item.name, item.category, item.manufacturer, item.colorName, item.location].filter(Boolean).join(' '),
      ),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
  const rows = visible.map((item) => ({ id: item.id }));
  const shownHeaders = hideUnit ? headers.filter((header) => header.key !== 'unit') : headers;

  return (
    <div className="jobs-picker__body">
      {allowOwn && (
        <ContentSwitcher
          size="lg"
          selectedIndex={source === 'stock' ? 0 : 1}
          onChange={({ name }) => setSource(name === 'own' ? 'own' : 'stock')}
        >
          <Switch name="stock" text="Makerspace stock" />
          <Switch name="own" text="Recipient’s own material" />
        </ContentSwitcher>
      )}
      {source === 'stock' ? (
        <>
          <div className="jobs-picker__bar">
            <Search
              id="material-picker-search"
              size="lg"
              labelText={`Search ${noun}`}
              placeholder={`Search ${noun}, colour, manufacturer, location`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              autoComplete="off"
            />
            <FuzzySelectField
              id="material-picker-category"
              titleText="Category"
              placeholder="All categories"
              size="lg"
              options={categories}
              value={category}
              onChange={setCategory}
            />
          </div>
          <DataTable rows={rows} headers={shownHeaders} size="lg" radio>
            {({ rows: tableRows, headers: tableHeaders, getTableProps, getHeaderProps, getRowProps }) => (
              <TableContainer className="jobs-picker__table">
                <Table {...getTableProps()} aria-label={sale ? 'Articles in stock' : 'Materials in stock'}>
                  <TableHead>
                    <TableRow>
                      <th scope="col" className="cds--table-column-checkbox">
                        <span className="cds--visually-hidden">Select</span>
                      </th>
                      {tableHeaders.map((header) => {
                        const { key, ...props } = getHeaderProps({ header });
                        return (
                          <TableHeader key={key} {...props}>
                            {header.header}
                          </TableHeader>
                        );
                      })}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {tableRows.map((row) => {
                      const item = visible.find((entry) => entry.id === row.id);
                      if (!item) return null;
                      const { key, ...rowProps } = getRowProps({ row });
                      const pick = () => onPick({ kind: 'stock', item });
                      return (
                        <TableRow
                          key={key}
                          {...rowProps}
                          isSelected={item.id === selectedId}
                          className="mj-row-clickable"
                          onClick={(event: MouseEvent<HTMLElement>) => {
                            if (!(event.target as HTMLElement).closest('input, label')) pick();
                          }}
                        >
                          <TableSelectRow
                            radio
                            id={`material-picker-${item.id}`}
                            name="material-picker"
                            aria-label={`Select ${item.name}`}
                            checked={item.id === selectedId}
                            onSelect={pick}
                          />
                          <TableCell className="mj-secondary">{item.category}</TableCell>
                          <TableCell>
                            <span className="mj-inline jobs-picker__name">
                              {item.hex && (
                                <span
                                  className="mj-swatch"
                                  style={{ backgroundColor: item.hex }}
                                  role="img"
                                  aria-label={`Colour ${item.colorName ?? item.hex}`}
                                />
                              )}
                              <span>{item.name}</span>
                            </span>
                          </TableCell>
                          <TableCell>{item.manufacturer}</TableCell>
                          <TableCell>
                            <StockCell item={item} />
                          </TableCell>
                          <TableCell>{item.location}</TableCell>
                          <TableCell className="jobs-picker__nowrap">{priceRange(item)}</TableCell>
                          {!hideUnit && <TableCell>{item.unit}</TableCell>}
                        </TableRow>
                      );
                    })}
                    {visible.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={shownHeaders.length + 1}>
                          {articles.length > 0
                            ? `No ${noun} matches.`
                            : 'No material of this machine’s process in stock.'}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </DataTable>
        </>
      ) : (
        <section className="jobs-picker__own" aria-labelledby="material-picker-own-title">
          <div>
            <h3 id="material-picker-own-title" className="jobs-picker__own-title">
              Recipient’s own material
            </h3>
            <p className="mj-secondary">
              Brought along by the recipient; recorded for the run, never booked from stock or charged.
            </p>
          </div>
          <div className="jobs-picker__own-form">
            <TextInput
              id="material-picker-own-label"
              size="lg"
              labelText="Label"
              placeholder="For example PLA · Sunlu"
              value={ownLabel}
              onChange={(event) => setOwnLabel(event.target.value)}
            />
            <FuzzySelectField
              id="material-picker-own-type"
              titleText="Category"
              placeholder="Select a category"
              size="lg"
              options={categories}
              value={ownType}
              onChange={setOwnType}
            />
            <Button
              kind="tertiary"
              size="lg"
              disabled={!ownLabel.trim() && !ownType}
              onClick={() => onPick({ kind: 'own', label: ownLabel.trim(), category: ownType })}
            >
              Use
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function StockCell({ item }: { item: CatalogItem }) {
  const empty = item.stock <= 0;
  return (
    <div className="mj-cell-stack">
      <span className={empty ? 'jobs-picker__out' : undefined}>{empty ? 'Out of stock' : stockText(item)}</span>
      {!empty && item.lowStock && <span className="mj-secondary">Low stock</span>}
    </div>
  );
}

/** The chosen material, as the app's usage editor shows it: swatch, name, category and stock, and Change. */
export function SelectedMaterial({ picked, onChange }: { picked: PickedMaterial; onChange: () => void }) {
  const own = picked.kind === 'own';
  const name = own ? picked.label || picked.category || 'Recipient’s own material' : picked.item.name;
  const detail = own
    ? `Recipient’s own${picked.category && picked.label ? ` · ${picked.category}` : ''} · not booked, not charged`
    : `${picked.item.category} · ${stockText(picked.item)} in stock`;
  const hex = own ? undefined : picked.item.hex;
  return (
    <div className="jobs-usage__material proto-selected-material">
      <span
        className={hex ? 'mj-swatch' : 'mj-swatch jobs-usage__swatch--none'}
        style={hex ? { backgroundColor: hex } : undefined}
        aria-hidden="true"
      />
      <span className="jobs-usage__material-text">
        <strong>{name}</strong>
        <span className="mj-secondary"> {detail}</span>
      </span>
      <Button kind="ghost" size="lg" onClick={onChange}>
        Change
      </Button>
    </div>
  );
}
