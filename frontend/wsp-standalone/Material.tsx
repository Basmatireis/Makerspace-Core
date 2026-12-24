import { useState } from 'react';
import { Button, Modal, Search, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, TableToolbar, TableToolbarContent, TextInput, Toggle } from '@carbon/react';
import { ChevronDown, Edit, View, ViewOff } from '@carbon/icons-react';
import { PageShell } from '../src/app/PageShell';
import { articles, type MaterialType } from './model';
import { useMaterial } from './parts';
import { useStore } from './store';

export function MaterialPage() {
  const { sections, types, devices, hidden, set } = useStore();
  const { label, of, visible } = useMaterial();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<MaterialType | null>(null);
  const [colors, setColors] = useState(false);
  const needle = query.trim().toLowerCase();
  const matches = (type: MaterialType) => `${type.name} ${type.de}`.toLowerCase().includes(needle) || of(type.name).some((article) => label(article).toLowerCase().includes(needle));
  return (
    <PageShell title="Material" width="wide" breadcrumbs={[{ label: 'Website' }]}>
      <TableContainer>
        <TableToolbar aria-label="Material">
          <TableToolbarContent className="wx-toolbar">
            <Search size="lg" labelText="Search material" placeholder="Search a material or colour" value={query} onChange={(event) => setQuery(event.target.value)} />
            <Button kind="secondary" size="lg" onClick={() => setColors(true)}>Colour names</Button>
          </TableToolbarContent>
        </TableToolbar>
        <div className="wx-material">
          {sections.map((section) => {
            const rows = types.filter((type) => type.section === section.id && matches(type));
            if (!rows.length) return null;
            const uses = devices.filter((device) => device.onWebsite && section.process && device.process === section.process).map((device) => device.name);
            return (
              <section key={section.id}>
                <h2>{section.name.de}<small>{uses.length ? `for ${uses.join(', ')}` : 'not tied to a machine'}</small></h2>
                {rows.map((type) => {
                  const list = visible(type.name);
                  const hexes = [...new Set(list.filter((article) => article.hex && article.color).map((article) => article.hex!))];
                  const expanded = open === type.name || (needle !== '' && !`${type.name} ${type.de}`.toLowerCase().includes(needle));
                  return (
                    <div key={type.name} className={`wx-type${type.shown ? '' : ' wx-type--off'}`}>
                      <div className="wx-type__row">
                        <button type="button" className="wx-type__open" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : type.name)}>
                          <ChevronDown className="wx-type__arrow" />
                          <span><strong>{type.de}</strong><small>{type.hint || (type.de === type.name ? '' : type.name)}</small></span>
                          <span className="wx-dots" aria-hidden="true">{type.shown && hexes.map((hex) => <i key={hex} style={{ background: hex }} />)}</span>
                          <span className="wx-quiet wx-type__count">{type.shown ? `${list.length}${list.length < of(type.name).length ? ` of ${of(type.name).length}` : ''}` : 'Hidden'}</span>
                        </button>
                        <Button hasIconOnly kind="ghost" size="md" renderIcon={Edit} iconDescription={`Name and hint of ${type.de}`} tooltipPosition="left" onClick={() => setEditing(type)} />
                        <Toggle id={`type-${type.name}`} size="sm" hideLabel labelText={`${type.de} on the website`} toggled={type.shown} onToggle={(shown) => set((now) => ({ types: now.types.map((item) => (item.name === type.name ? { ...item, shown } : item)) }))} />
                      </div>
                      {expanded && (
                        <div className="wx-articles">
                          {of(type.name).length === 0 && <p className="wx-quiet">Used up in the machine, so visitors do not need to see it.</p>}
                          {of(type.name).filter((article) => !needle || type.de.toLowerCase().includes(needle) || label(article).toLowerCase().includes(needle)).map((article) => {
                            const off = hidden.includes(article.id) || !type.shown;
                            return (
                              <button key={article.id} type="button" aria-pressed={!off} disabled={!type.shown} title={off ? 'Hidden. Click to show.' : 'On the website. Click to hide.'}
                                onClick={() => set((now) => ({ hidden: now.hidden.includes(article.id) ? now.hidden.filter((id) => id !== article.id) : [...now.hidden, article.id] }))}>
                                {article.hex && article.color && <i style={{ background: article.hex }} />}
                                <span>{label(article)}<small>{[article.color ? article.variant : null, article.inStock ? null : 'out of stock'].filter(Boolean).join(', ')}</small></span>
                                {off ? <ViewOff /> : <View className="wx-eye" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      </TableContainer>
      {colors && <ColorNames onClose={() => setColors(false)} />}
      {editing && (
        <TypeDialog type={editing} onClose={() => setEditing(null)} onSave={(type) => { set((now) => ({ types: now.types.map((item) => (item.name === type.name ? type : item)) })); setEditing(null); }} />
      )}
    </PageShell>
  );
}

function TypeDialog({ type, onClose, onSave }: { type: MaterialType; onClose: () => void; onSave: (type: MaterialType) => void }) {
  const [value, setValue] = useState(type);
  return (
    <Modal open size="xs" modalLabel={`Material type ${type.name}`} modalHeading="Name and hint" primaryButtonText="Save" secondaryButtonText="Cancel" onRequestClose={onClose} onRequestSubmit={() => onSave(value)}>
      <Stack gap={5}>
        <TextInput id="t-de" labelText="Name in German" value={value.de} onChange={(event) => setValue({ ...value, de: event.target.value })} />
        <TextInput id="t-en" labelText="Name in English" value={value.en} onChange={(event) => setValue({ ...value, en: event.target.value })} />
        <TextInput id="t-hint" labelText="Hint" helperText="What it is good for, in a few words" value={value.hint} onChange={(event) => setValue({ ...value, hint: event.target.value })} />
      </Stack>
    </Modal>
  );
}

function ColorNames({ onClose }: { onClose: () => void }) {
  const { colorNames, set } = useStore();
  const [names, setNames] = useState(colorNames);
  const [query, setQuery] = useState('');
  const rows = [...new Map(articles.filter((article) => article.color).map((article) => [article.color!.toLowerCase(), article])).entries()]
    .map(([key, article]) => ({ key, name: article.color!, hex: article.hex, count: articles.filter((item) => item.color?.toLowerCase() === key).length }))
    .filter((row) => `${row.name} ${names[row.key]}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return (
    <Modal open size="sm" hasScrollingContent modalHeading="Colour names" primaryButtonText="Save" secondaryButtonText="Cancel" onRequestClose={onClose} onRequestSubmit={() => { set(() => ({ colorNames: names })); onClose(); }}>
      <p className="wx-gap">The inventory has the English name. One German name counts for every article in that colour, also for new ones.</p>
      <Search size="md" labelText="Search colours" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
      <Table size="md" aria-label="Colour names">
        <TableHead><TableRow><TableHeader>Inventory</TableHeader><TableHeader>German</TableHeader><TableHeader>Articles</TableHeader></TableRow></TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell><span className="wx-title"><i className="wx-chip" style={{ background: row.hex ?? 'none' }} />{row.name}</span></TableCell>
              <TableCell><TextInput id={`c-${row.key}`} size="sm" hideLabel labelText={`German name of ${row.name}`} value={names[row.key] ?? ''} onChange={(event) => setNames({ ...names, [row.key]: event.target.value })} /></TableCell>
              <TableCell>{row.count}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Modal>
  );
}
