import {
  Button,
  ContentSwitcher,
  DataTable,
  InlineLoading,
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
  Tag,
  TextInput,
} from '@carbon/react';
import { ArrowLeft, Checkmark } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type MouseEvent } from 'react';
import {
  mountTerminalStaffOwnFilament,
  mountTerminalStaffSpool,
} from '../../../../api/generated/kiosk-staff/kiosk-staff';
import type { TerminalStaffPrinter, TerminalStaffPrinterSlot } from '../../../../api/generated/models';
import { FuzzySelectField } from '../../../../app/components/FuzzyComboBox';
import { fuzzyScore } from '../../../../app/fuzzy';
import { kioskSpoolErrorText } from '../errors';
import { kioskFilamentArticlesQuery, kioskSlotSpoolsQuery, kioskStaffKeys } from '../queries';
import { describeSpool, reportedCategory, slotLabel } from './slots';

const headers = [
  { key: 'spool', header: 'Spool' },
  { key: 'material', header: 'Material' },
  { key: 'left', header: 'Left' },
];

type Mount = { kind: 'spool'; spoolId: string } | { kind: 'own'; label: string | null; materialTypeId: string | null };

/**
 * Mount a spool in an empty slot: a spool from the inventory (not mounted anywhere; spools of the material and colour
 * the printer reports without a tag first) or the recipient's own filament. Back and Mount sit at the bottom.
 */
export function MountSpool({
  printer,
  slot,
  onDone,
}: {
  printer: TerminalStaffPrinter;
  slot: TerminalStaffPrinterSlot;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [source, setSource] = useState<'stock' | 'own'>('stock');
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [ownLabel, setOwnLabel] = useState('');
  const [ownType, setOwnType] = useState<string | null>(null);
  const spools = useQuery(kioskSlotSpoolsQuery(slot.id));
  const articles = useQuery({ ...kioskFilamentArticlesQuery(), enabled: source === 'own' });
  const reported = slot.report && !slot.report.tagged ? slot.report : null;
  const typeOptions = (articles.data?.materialTypes ?? []).map((type) => ({ id: type.id, label: type.name }));
  const ownTypeValue =
    ownType ??
    reportedCategory(
      reported?.materialType,
      typeOptions.map(({ id, label }) => ({ id, name: label })),
    );
  const mount = useMutation({
    mutationKey: kioskStaffKeys.all,
    mutationFn: (value: Mount) =>
      value.kind === 'spool'
        ? mountTerminalStaffSpool(slot.id, { spoolId: value.spoolId, replace: false })
        : mountTerminalStaffOwnFilament(slot.id, { label: value.label, materialTypeId: value.materialTypeId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: kioskStaffKeys.printers() });
      onDone();
    },
  });
  const visible = (spools.data?.spools ?? [])
    .map((spool) => ({
      spool,
      score: fuzzyScore(
        query,
        [spool.displayId, spool.materialName, spool.materialTypeName, spool.colorName, spool.manufacturer]
          .filter(Boolean)
          .join(' '),
      ),
    }))
    .filter((entry) => entry.score > 0)
    .map((entry) => entry.spool);
  const chosenSpool = visible.find((spool) => spool.id === chosen);
  const ownReady = Boolean(ownLabel.trim() || ownTypeValue);

  const submit = () => {
    if (source === 'own') {
      mount.mutate({ kind: 'own', label: ownLabel.trim() || null, materialTypeId: ownTypeValue });
    } else if (chosenSpool) {
      mount.mutate({ kind: 'spool', spoolId: chosenSpool.id });
    }
  };

  return (
    <div className="kiosk-staff-page kiosk-staff-wizard kiosk-spools-mount">
      <h1 className="tablet-identify__title">
        Mount a spool{' '}
        <span className="kiosk-staff-run__eyebrow">
          · {printer.name}, {slotLabel(slot)}
        </span>
      </h1>
      {reported && (
        <p className="kiosk-spools-slot__detail">
          The printer reports {[reported.materialType, reported.subBrand].filter(Boolean).join(' ')} without a tag.
          Matching spools are listed first.
        </p>
      )}
      <ContentSwitcher
        size="lg"
        selectedIndex={source === 'stock' ? 0 : 1}
        onChange={({ name }) => setSource(name === 'own' ? 'own' : 'stock')}
      >
        <Switch name="stock" text="Makerspace spool" />
        <Switch name="own" text="Recipient’s own filament" />
      </ContentSwitcher>
      {source === 'own' ? (
        <div className="kiosk-staff-form kiosk-spools-mount__own">
          <TextInput
            id="kiosk-mount-own-label"
            size="lg"
            labelText="Label"
            placeholder="For example PLA · Sunlu · red"
            maxLength={80}
            autoComplete="off"
            value={ownLabel}
            onChange={(event) => setOwnLabel(event.target.value)}
          />
          <FuzzySelectField
            id="kiosk-mount-own-material"
            titleText="Material"
            placeholder="Select a material"
            size="lg"
            options={typeOptions}
            value={ownTypeValue}
            onChange={setOwnType}
          />
          <p className="cds--form__helper-text">
            Recorded for the runs on this slot, never booked from stock or charged.
          </p>
        </div>
      ) : (
        <div className="kiosk-staff-table">
          <Search
            id="kiosk-mount-search"
            size="lg"
            labelText="Search spools"
            placeholder="Spool number, material or colour"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
          />
          {spools.isPending && <InlineLoading description="Loading spools…" />}
          {spools.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Spools could not be loaded"
              subtitle={kioskSpoolErrorText(spools.error)}
            />
          )}
          {spools.isSuccess && (
            <DataTable rows={visible.map((spool) => ({ id: spool.id }))} headers={headers} size="xl" radio>
              {({ rows, headers: tableHeaders, getTableProps, getHeaderProps, getRowProps }) => (
                <TableContainer>
                  <Table {...getTableProps()} aria-label="Spools that are not mounted">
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
                      {rows.map((row) => {
                        const spool = visible.find((item) => item.id === row.id);
                        if (!spool) return null;
                        const { key, ...rowProps } = getRowProps({ row });
                        const shown = describeSpool(spool);
                        return (
                          <TableRow
                            key={key}
                            {...rowProps}
                            isSelected={spool.id === chosen}
                            className="kiosk-staff-table__row"
                            onClick={(event: MouseEvent<HTMLElement>) => {
                              if (!(event.target as HTMLElement).closest('input, label')) setChosen(spool.id);
                            }}
                          >
                            <TableSelectRow
                              radio
                              id={`kiosk-mount-${spool.id}`}
                              name="kiosk-mount-spool"
                              aria-label={`Select ${spool.displayId}`}
                              checked={spool.id === chosen}
                              onSelect={() => setChosen(spool.id)}
                            />
                            <TableCell>{spool.displayId}</TableCell>
                            <TableCell>
                              <span className="mj-inline">
                                {shown.hex && (
                                  <span
                                    className="mj-swatch"
                                    style={{ backgroundColor: shown.hex }}
                                    aria-hidden="true"
                                  />
                                )}
                                <span>{[shown.colour, shown.detail].filter(Boolean).join(' · ')}</span>
                              </span>
                            </TableCell>
                            <TableCell>
                              {Math.round(Number(spool.remainingG))} g{' '}
                              {spool.matchesReport && (
                                <Tag type="green" size="sm">
                                  Matches
                                </Tag>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {visible.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={headers.length + 1}>No free spool found.</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </DataTable>
          )}
        </div>
      )}
      {mount.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Not mounted"
          subtitle={kioskSpoolErrorText(mount.error)}
        />
      )}
      <div className="kiosk-staff-wizard__nav">
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={onDone}>
          Back
        </Button>
        <Button
          size="xl"
          renderIcon={Checkmark}
          disabled={mount.isPending || (source === 'own' ? !ownReady : !chosenSpool)}
          onClick={submit}
        >
          {source === 'own' ? 'Mount own filament' : `Mount ${chosenSpool?.displayId ?? ''}`.trim()}
        </Button>
      </div>
    </div>
  );
}
