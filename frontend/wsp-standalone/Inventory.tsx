import { useState } from 'react';
import { Checkbox, Modal, Search, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, TableToolbar, TableToolbarContent, Tag, TextInput } from '@carbon/react';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { PageSectionTabs } from '../src/features/machinelogbook/components/machineParts';
import { articles, type Article, type MaterialType } from './model';
import { useStore } from './store';

const sameColor = (article: Article) => articles.filter((item) => item.color?.toLowerCase() === article.color?.toLowerCase()).length;

export function InventoryPage() {
  const notify = useNotify();
  const [tab, setTab] = useState('types');
  return (
    <PageShell
      title="Inventory" width="wide" breadcrumbs={[{ label: 'Workshop' }, { label: 'Inventory' }]}
      tabs={
        <PageSectionTabs
          label="Inventory sections" selected={tab}
          sections={[{ id: 'articles', label: 'Articles' }, { id: 'spools', label: 'Spools' }, { id: 'types', label: 'Categories' }, { id: 'bin', label: 'Recycle bin' }]}
          onChange={(id) => (id === 'articles' || id === 'types' ? setTab(id) : notify({ kind: 'info', title: 'This tab stays as it is today' }))}
        />
      }
    >
      {tab === 'types' ? <Categories /> : <Articles />}
    </PageShell>
  );
}

function Categories() {
  const { types, set } = useStore();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<MaterialType | null>(null);
  const rows = types.filter((type) => `${type.name} ${type.de}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <TableContainer>
      <TableToolbar aria-label="Categories"><TableToolbarContent className="wx-toolbar"><Search size="lg" labelText="Search categories" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} /></TableToolbarContent></TableToolbar>
      <Table aria-label="Categories">
        <TableHead><TableRow><TableHeader>Name</TableHeader><TableHeader className="wx-wide">Kind</TableHeader><TableHeader className="wx-wide">Processes</TableHeader><TableHeader className="wx-wide">Variants</TableHeader><TableHeader>Articles</TableHeader><TableHeader>Website</TableHeader></TableRow></TableHead>
        <TableBody>
          {rows.map((type) => (
            <TableRow key={type.name} className="wx-row" onClick={() => setEditing(type)}>
              <TableCell><button type="button" className="wx-name" onClick={(event) => { event.stopPropagation(); setEditing(type); }}>{type.name}</button></TableCell>
              <TableCell className="wx-wide">{type.kind}</TableCell>
              <TableCell className="wx-wide">{type.process ?? '–'}</TableCell>
              <TableCell className="wx-wide">{type.variants.map((variant) => variant.name).join(', ') || '–'}</TableCell>
              <TableCell>{articles.filter((article) => article.type === type.name).length}</TableCell>
              <TableCell>{type.shown ? <Tag size="sm" type="green">{type.de || type.name}</Tag> : <span className="wx-quiet">Not shown</span>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {editing && <CategoryDialog type={editing} onClose={() => setEditing(null)} onSave={(type) => { set((now) => ({ types: now.types.map((item) => (item.name === type.name ? type : item)) })); setEditing(null); }} />}
    </TableContainer>
  );
}

function CategoryDialog({ type, onClose, onSave }: { type: MaterialType; onClose: () => void; onSave: (type: MaterialType) => void }) {
  const [value, setValue] = useState(type);
  return (
    <Modal open size="sm" modalLabel="Category" modalHeading={type.name} primaryButtonText="Save" secondaryButtonText="Cancel" onRequestClose={onClose} onRequestSubmit={() => onSave(value)}>
      <Stack gap={5}>
        <p className="wx-quiet">Kind, unit, processes and prices stay here as they are today.</p>
        <Checkbox id="t-shown" labelText="Show on the website" checked={value.shown} onChange={(_, { checked }) => setValue({ ...value, shown: checked })} />
        {value.shown && (
          <div className="wx-names">
            <span className="cds--label">Name</span><span className="cds--label">In German</span>
            <strong>{type.name}</strong>
            <TextInput id="t-de" size="md" hideLabel labelText={`${type.name} in German`} placeholder={type.name} value={value.de} onChange={(event) => setValue({ ...value, de: event.target.value })} />
            {value.variants.map((variant) => [
              <span key={`${variant.name}-n`}>{variant.name}</span>,
              <TextInput key={variant.name} id={`v-${variant.name}`} size="md" hideLabel labelText={`${variant.name} in German`} placeholder={variant.name} value={variant.de}
                onChange={(event) => setValue({ ...value, variants: value.variants.map((item) => (item.name === variant.name ? { ...item, de: event.target.value } : item)) })} />,
            ])}
          </div>
        )}
      </Stack>
    </Modal>
  );
}

function Articles() {
  const { colorNames, set } = useStore();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Article | null>(null);
  const nameOf = (article: Article) => [article.type, article.variant, article.color ?? article.own].filter(Boolean).join(' ');
  const german = (article: Article) => colorNames[article.color?.toLowerCase() ?? ''] ?? '';
  const rows = articles.filter((article) => `${nameOf(article)} ${german(article)}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <TableContainer>
      <TableToolbar aria-label="Articles"><TableToolbarContent className="wx-toolbar"><Search size="lg" labelText="Search articles" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} /></TableToolbarContent></TableToolbar>
      <Table aria-label="Articles">
        <TableHead><TableRow><TableHeader className="wx-wide">Type</TableHeader><TableHeader>Name</TableHeader><TableHeader>Stock</TableHeader></TableRow></TableHead>
        <TableBody>
          {rows.map((article) => (
            <TableRow key={article.id} className="wx-row" onClick={() => setEditing(article)}>
              <TableCell className="wx-wide">{article.type}</TableCell>
              <TableCell><span className="wx-title">{article.color && <i className="wx-chip" style={{ background: article.hex ?? 'none' }} />}<button type="button" className="wx-name" onClick={(event) => { event.stopPropagation(); setEditing(article); }}>{nameOf(article)}</button></span></TableCell>
              <TableCell>{article.inStock ? <Tag size="sm" type="green">In stock</Tag> : <Tag size="sm" type="red">Empty</Tag>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {editing && <ArticleDialog article={editing} name={nameOf(editing)} german={german(editing)} onClose={() => setEditing(null)}
        onSave={(value) => { if (editing.color) set((now) => ({ colorNames: { ...now.colorNames, [editing.color!.toLowerCase()]: value } })); setEditing(null); }} />}
    </TableContainer>
  );
}

function ArticleDialog({ article, name, german, onClose, onSave }: { article: Article; name: string; german: string; onClose: () => void; onSave: (german: string) => void }) {
  const [value, setValue] = useState(german);
  const count = sameColor(article);
  return (
    <Modal open size="xs" modalLabel="Article" modalHeading={name} primaryButtonText="Save" secondaryButtonText="Cancel" onRequestClose={onClose} onRequestSubmit={() => onSave(value.trim())}>
      <Stack gap={5}>
        <p className="wx-quiet">Manufacturer, stock and location stay here as they are today.</p>
        {article.color && (
          <>
            <TextInput id="a-color" labelText="Colour" readOnly value={article.color} />
            <TextInput id="a-de" labelText="Colour in German" helperText={count > 1 ? `The same for all ${count} articles in this colour` : 'New articles in this colour take it over'} value={value} onChange={(event) => setValue(event.target.value)} />
          </>
        )}
      </Stack>
    </Modal>
  );
}
