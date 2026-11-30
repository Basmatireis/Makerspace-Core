import {
  Button,
  ContentSwitcher,
  DataTable,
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
  TextInput,
} from '@carbon/react';
import { useState, type MouseEvent } from 'react';
import type { TerminalStaffMaterial, TerminalStaffMaterialCatalog } from '../../../api/generated/models';
import { FuzzySelectField } from '../../../app/components/FuzzyComboBox';
import { fuzzyScore } from '../../../app/fuzzy';
import { articleUnitLabel, unitSymbol } from '../../machinelogbook/units';
import { stockText } from './format';
import type { PickedMaterial } from './manualRun';

const headers = [
  { key: 'category', header: 'Category' },
  { key: 'name', header: 'Name' },
  { key: 'manufacturer', header: 'Manufacturer' },
  { key: 'stock', header: 'Stock' },
  { key: 'location', header: 'Location' },
  { key: 'unit', header: 'Unit' },
];

function StockCell({ material }: { material: TerminalStaffMaterial }) {
  const empty = Number(material.quantity) <= 0;
  return (
    <div className="mj-cell-stack">
      <span className={empty ? 'jobs-picker__out' : undefined}>{empty ? 'Out of stock' : stockText(material)}</span>
      {!empty && material.stockState === 'low_stock' && <span className="mj-secondary">Low stock</span>}
    </div>
  );
}

/**
 * The app's material picker (MaterialPickerModal's body) inline on the tablet, fed by the kiosk's catalog of the
 * machine's process: search and category, the articles with stock, location and unit (no prices), and behind a
 * switch at the top the recipient's own material.
 */
export function MaterialPicker({
  catalog,
  selectedId,
  onPick,
  allowOwn = true,
  hideUnit = false,
  initialCategory = null,
}: {
  catalog: TerminalStaffMaterialCatalog;
  selectedId?: string;
  onPick: (picked: PickedMaterial) => void;
  /** Offer the recipient's own material behind a switch (not for a new spool, which is always stock). */
  allowOwn?: boolean;
  /** Leave out the Unit column, as for filament, which is always in grams. */
  hideUnit?: boolean;
  /** The category chosen at first, such as the material a printer reports. */
  initialCategory?: string | null;
}) {
  // Own material sits behind a switch at the top, so it is one tap away however long the stock list is.
  const [source, setSource] = useState<'stock' | 'own'>('stock');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(initialCategory);
  const [ownLabel, setOwnLabel] = useState('');
  const [ownType, setOwnType] = useState<string | null>(null);
  const articles = catalog.materials;
  const categories = [...new Map(articles.map((item) => [item.materialTypeId, item.materialTypeName])).entries()].map(
    ([id, label]) => ({ id, label }),
  );
  const visible = articles
    .filter((item) => !category || item.materialTypeId === category)
    .map((item) => ({
      item,
      score: fuzzyScore(
        search,
        [item.name, item.materialTypeName, item.manufacturer, item.colorName, item.storageLocation]
          .filter(Boolean)
          .join(' '),
      ),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
  const rows = visible.map((item) => ({ id: item.id }));
  const columns = hideUnit ? headers.filter((header) => header.key !== 'unit') : headers;
  const typeOptions = catalog.materialTypes.map((type) => ({
    id: type.id,
    label: `${type.name} (${unitSymbol(type.unit)})`,
  }));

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
      {source === 'stock' || !allowOwn ? (
        <>
          <div className="jobs-picker__bar">
            <Search
              id="kiosk-material-search"
              size="lg"
              labelText="Search material"
              placeholder="Search material, colour, manufacturer, location"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              autoComplete="off"
            />
            <FuzzySelectField
              id="kiosk-material-category"
              titleText="Category"
              placeholder="All categories"
              size="lg"
              options={categories}
              value={category}
              onChange={setCategory}
            />
          </div>
          <DataTable rows={rows} headers={columns} size="lg" radio>
            {({ rows: tableRows, headers: tableHeaders, getTableProps, getHeaderProps, getRowProps }) => (
              <TableContainer className="jobs-picker__table">
                <Table {...getTableProps()} aria-label="Materials in stock">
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
                      const material = visible.find((item) => item.id === row.id);
                      if (!material) return null;
                      const { key, ...rowProps } = getRowProps({ row });
                      const pick = () => onPick({ kind: 'stock', material });
                      return (
                        <TableRow
                          key={key}
                          {...rowProps}
                          isSelected={material.id === selectedId}
                          className="mj-row-clickable"
                          onClick={(event: MouseEvent<HTMLElement>) => {
                            if (!(event.target as HTMLElement).closest('input, label')) pick();
                          }}
                        >
                          <TableSelectRow
                            radio
                            id={`kiosk-material-${material.id}`}
                            name="kiosk-material"
                            aria-label={`Select ${material.name}`}
                            checked={material.id === selectedId}
                            onSelect={pick}
                          />
                          <TableCell className="mj-secondary">{material.materialTypeName}</TableCell>
                          <TableCell>
                            <span className="mj-inline jobs-picker__name">
                              {material.colorHex && (
                                <span
                                  className="mj-swatch"
                                  style={{ backgroundColor: material.colorHex }}
                                  role="img"
                                  aria-label={`Colour ${material.colorName ?? material.colorHex}`}
                                />
                              )}
                              <span>{material.name}</span>
                            </span>
                          </TableCell>
                          <TableCell>{material.manufacturer || '—'}</TableCell>
                          <TableCell>
                            <StockCell material={material} />
                          </TableCell>
                          <TableCell>{material.storageLocation || '—'}</TableCell>
                          {!hideUnit && <TableCell>{articleUnitLabel(material.unit, material.countLabel)}</TableCell>}
                        </TableRow>
                      );
                    })}
                    {visible.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={columns.length + 1}>
                          {articles.length > 0
                            ? 'No material matches.'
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
        <section className="jobs-picker__own" aria-labelledby="kiosk-material-own-title">
          <div>
            <h3 id="kiosk-material-own-title" className="jobs-picker__own-title">
              Recipient’s own material
            </h3>
            <p className="mj-secondary">
              Brought along by the recipient; recorded for the run, never booked from stock or charged.
            </p>
          </div>
          <div className="jobs-picker__own-form">
            <TextInput
              id="kiosk-material-own-label"
              size="lg"
              labelText="Label"
              placeholder="For example PLA · Sunlu"
              maxLength={120}
              autoComplete="off"
              value={ownLabel}
              onChange={(event) => setOwnLabel(event.target.value)}
            />
            <FuzzySelectField
              id="kiosk-material-own-type"
              titleText="Category"
              placeholder="Select a category"
              size="lg"
              options={typeOptions}
              value={ownType}
              onChange={setOwnType}
            />
            <Button
              kind="tertiary"
              size="lg"
              disabled={!ownLabel.trim() && !ownType}
              onClick={() =>
                onPick({
                  kind: 'own',
                  label: ownLabel.trim(),
                  materialType: catalog.materialTypes.find((type) => type.id === ownType) ?? null,
                })
              }
            >
              Use
            </Button>
          </div>
          {catalog.materialTypes.length === 0 && (
            <InlineNotification
              kind="info"
              lowContrast
              hideCloseButton
              title="No category for this machine"
              subtitle="Describe the material with a label."
            />
          )}
        </section>
      )}
    </div>
  );
}

/** The chosen material, as the app's usage editor shows it: swatch, name, category and stock, and Change. */
export function SelectedMaterial({ picked, onChange }: { picked: PickedMaterial; onChange: () => void }) {
  const own = picked.kind === 'own';
  const name = own ? picked.label || picked.materialType?.name || 'Recipient’s own material' : picked.material.name;
  const detail = own
    ? `Recipient’s own${picked.materialType && picked.label ? ` · ${picked.materialType.name}` : ''} · not booked, not charged`
    : `${picked.material.materialTypeName} · ${stockText(picked.material)} in stock`;
  const hex = own ? undefined : (picked.material.colorHex ?? undefined);
  return (
    <div className="jobs-usage__material kiosk-staff-selected-material">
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
