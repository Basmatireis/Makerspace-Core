/* PROTOTYPE */
import { useState } from 'react';
import { Button, Checkbox, ContentSwitcher, Modal, RadioButton, RadioButtonGroup, Search, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, TableToolbar, TableToolbarContent, Tag, TextArea, TextInput, Toggle } from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { AUTO, initial, NOW, PLACES, ROLES, say, SCREENS, statusOf, when, type Announcement, type Lang, type Place, type Source } from './model';

const STATUS = { live: ['Showing', 'green'], planned: ['Planned', 'blue'], ended: ['Ended', 'gray'] } as const;
const ORDER = { live: 0, planned: 1, ended: 2 };
const AUTO_PLACES: Place[] = ['website', 'screens', 'kiosk'];
const SOURCES: { id: Source; label: string; from: string }[] = [
  { id: 'breaks', label: 'Breaks', from: 'from Open Days' },
  { id: 'events', label: 'Events', from: 'with a public page' },
];
const placeText = (item: Announcement) =>
  PLACES.filter(({ id }) => item.places.includes(id))
    .map(({ id, label }) => (id === 'screens' && item.screens.length ? `${label}: ${item.screens.join(', ')}` : id === 'app' ? `${label}: ${item.roles.join(', ')}` : label))
    .join(' · ');

export function AnnouncementsPage() {
  const notify = useNotify();
  const [items, setItems] = useState(initial);
  const [auto, setAuto] = useState<Record<Source, Place[]>>({ breaks: ['website'], events: ['website'] });
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Announcement | 'new' | null>(null);
  const rows = [
    ...items.map((item) => ({ id: item.id, title: item.title.de, text: item.text.de, places: placeText(item), from: item.from, until: item.until, item })),
    ...AUTO.filter(({ source }) => auto[source].length).map((entry) => ({
      ...entry, item: null, places: PLACES.filter(({ id }) => auto[entry.source].includes(id)).map(({ label }) => label).join(' · '),
    })),
  ]
    .filter((row) => `${row.title} ${row.text}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => ORDER[statusOf(a)] - ORDER[statusOf(b)] || a.from.localeCompare(b.from));
  const save = (item: Announcement) => {
    setItems((now) => (now.some(({ id }) => id === item.id) ? now.map((old) => (old.id === item.id ? item : old)) : [item, ...now]));
    setOpen(null);
    notify({ kind: 'success', title: statusOf(item) === 'planned' ? 'Announcement planned' : 'Announcement saved' });
  };
  const toggle = (source: Source, place: Place, on: boolean) =>
    setAuto((now) => ({ ...now, [source]: on ? [...now[source], place] : now[source].filter((id) => id !== place) }));
  return (
    <PageShell title="Announcements" width="wide">
      <div className="wx-stack">
        <TableContainer>
          <TableToolbar aria-label="Announcements">
            <TableToolbarContent className="wx-toolbar">
              <Search size="lg" labelText="Search announcements" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
              <Button size="lg" renderIcon={Add} onClick={() => setOpen('new')}>New announcement</Button>
            </TableToolbarContent>
          </TableToolbar>
          <Table aria-label="Announcements" size="xl">
            <TableHead>
              <TableRow>
                <TableHeader>Announcement</TableHeader>
                <TableHeader className="wx-wide">Where</TableHeader>
                <TableHeader className="wx-date">When</TableHeader>
                <TableHeader>Status</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => {
                const [label, type] = STATUS[statusOf(row)];
                return (
                  <TableRow key={row.id} className={row.item ? 'wx-row' : undefined} onClick={() => row.item && setOpen(row.item)}>
                    <TableCell>
                      <span className="wx-title">
                        <span>
                          {row.item ? <button type="button" className="wx-name" onClick={(event) => { event.stopPropagation(); setOpen(row.item); }}>{row.title}</button> : <strong className="mx-auto">{row.title}</strong>}
                          <small>{row.item ? row.text : 'Automatic'}</small>
                          <small className="mx-narrow">{row.places}</small>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="wx-wide">{row.places}</TableCell>
                    <TableCell className="wx-date">{when(row)}</TableCell>
                    <TableCell><Tag size="sm" type={type}>{label}</Tag></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
        <section className="wx-panel">
          <header className="wx-panel__head"><h2>Automatic announcements</h2></header>
          <div className="mx-sources">
            {SOURCES.map(({ id: source, label, from }) => (
              <fieldset key={source}>
                <legend>{label} <span className="wx-quiet">{from}</span></legend>
                <div>
                  {AUTO_PLACES.map((place) => (
                    <Checkbox key={place} id={`${source}-${place}`} labelText={PLACES.find(({ id }) => id === place)!.label} checked={auto[source].includes(place)} onChange={(_, { checked }) => toggle(source, place, checked)} />
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </section>
      </div>
      {open && <Editor entry={open === 'new' ? undefined : open} onClose={() => setOpen(null)} onSave={save} />}
    </PageShell>
  );
}

function Editor({ entry, onClose, onSave }: { entry?: Announcement; onClose: () => void; onSave: (item: Announcement) => void }) {
  const [lang, setLang] = useState<Lang>('de');
  const [tried, setTried] = useState(false);
  const [value, setValue] = useState<Announcement>(entry ?? {
    id: `n${Date.now()}`, title: { de: '', en: '' }, text: { de: '', en: '' }, link: '', important: false,
    places: ['website', 'screens', 'kiosk'], screens: [], roles: ['Supervisor'], from: NOW, until: '2026-12-28T20:00',
  });
  const [someScreens, setSomeScreens] = useState(value.screens.length > 0);
  const put = (change: Partial<Announcement>) => setValue((now) => ({ ...now, ...change }));
  const write = (key: 'title' | 'text') => (event: { target: { value: string } }) => put({ [key]: { ...value[key], [lang]: event.target.value } });
  const has = (place: Place) => value.places.includes(place);
  const flip = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((other) => other !== item));
  const errors = {
    title: !value.title.de.trim() && 'Enter a German title',
    places: !value.places.length && 'Choose at least one place',
    screens: has('screens') && someScreens && !value.screens.length && 'Choose at least one screen',
    roles: has('app') && !value.roles.length && 'Choose at least one role',
    until: Boolean(value.until) && value.until <= value.from && 'The end must be after the start',
  };
  const submit = () => {
    setTried(true);
    if (Object.values(errors).some(Boolean)) { if (errors.title) setLang('de'); return; }
    onSave({ ...value, screens: has('screens') && someScreens ? value.screens : [] });
  };
  const ended = entry && statusOf(entry) === 'ended';
  const stop = entry && statusOf(entry) === 'live';
  return (
    <Modal open size="lg" modalHeading={entry ? 'Edit announcement' : 'New announcement'} primaryButtonText={entry ? 'Save' : value.from > NOW ? 'Plan' : 'Show now'} secondaryButtonText="Cancel" onRequestClose={onClose} onRequestSubmit={submit}>
      <div className="mx-editor">
        <div className="wx-stack">
          <div className="wx-lang">
            <ContentSwitcher size="sm" aria-label="Language" selectedIndex={lang === 'de' ? 0 : 1} onChange={({ name }) => setLang(name as Lang)}>
              <Switch name="de" text="Deutsch" />
              <Switch name="en" text="English" />
            </ContentSwitcher>
          </div>
          <TextInput id="a-title" labelText="Title" placeholder={lang === 'en' ? value.title.de : ''} value={value.title[lang]} onChange={write('title')} invalid={tried && lang === 'de' && Boolean(errors.title)} invalidText={errors.title} />
          <TextArea id="a-text" labelText="Text (optional)" rows={2} placeholder={lang === 'en' ? value.text.de : ''} value={value.text[lang]} onChange={write('text')} />
          <fieldset className="mx-places">
            <legend className="cds--label">Where</legend>
            {PLACES.map(({ id, label }) => (
              <div key={id}>
                <Checkbox id={`a-${id}`} labelText={label} checked={has(id)} onChange={(_, { checked }) => put({ places: flip(value.places, id, checked) })} />
                {id === 'screens' && has(id) && (
                  <div className="mx-sub">
                    <RadioButtonGroup legendText="" name="a-screens" valueSelected={someScreens ? 'some' : 'all'} onChange={(next) => setSomeScreens(next === 'some')}>
                      <RadioButton id="a-all" value="all" labelText="All screens" />
                      <RadioButton id="a-some" value="some" labelText="Only some" />
                    </RadioButtonGroup>
                    {someScreens && <div className="mx-options">{SCREENS.map((name) => <Checkbox key={name} id={`s-${name}`} labelText={name} checked={value.screens.includes(name)} onChange={(_, { checked }) => put({ screens: flip(value.screens, name, checked) })} />)}</div>}
                    {tried && errors.screens && <p className="mx-error">{errors.screens}</p>}
                  </div>
                )}
                {id === 'app' && has(id) && (
                  <div className="mx-sub">
                    <div className="mx-options">{ROLES.map((name) => <Checkbox key={name} id={`r-${name}`} labelText={name} checked={value.roles.includes(name)} onChange={(_, { checked }) => put({ roles: flip(value.roles, name, checked) })} />)}</div>
                    {tried && errors.roles && <p className="mx-error">{errors.roles}</p>}
                  </div>
                )}
              </div>
            ))}
            {tried && errors.places && <p className="mx-error">{errors.places}</p>}
          </fieldset>
          <div className="mx-times">
            <TextInput id="a-from" type="datetime-local" labelText="From" value={value.from} onChange={(event) => put({ from: event.target.value || NOW })} />
            <TextInput id="a-until" type="datetime-local" labelText="Until (optional)" value={value.until} onChange={(event) => put({ until: event.target.value })} invalid={tried && Boolean(errors.until)} invalidText={errors.until} />
          </div>
          <TextInput id="a-link" labelText="Link (optional)" placeholder="https://…" value={value.link} onChange={(event) => put({ link: event.target.value })} />
          <Toggle id="a-important" size="sm" labelText="Important" labelA="No" labelB="Yes" toggled={value.important} onToggle={(important) => put({ important })} />
          {stop && !ended && <Button kind="danger--tertiary" size="md" onClick={() => onSave({ ...value, until: NOW })}>Stop now</Button>}
        </div>
        <Previews value={value} lang={lang} />
      </div>
    </Modal>
  );
}

/** Where it appears, each place in its own look. */
function Previews({ value, lang }: { value: Announcement; lang: Lang }) {
  const title = say(value.title, lang) || 'Titel';
  const text = say(value.text, lang);
  const band = `pv-band${value.important ? ' pv-band--important' : ''}`;
  const shown = PLACES.filter(({ id }) => value.places.includes(id));
  return (
    <div className="pv" aria-label="Preview" role="group">
      {shown.map(({ id, label }) => (
        <figure key={id}>
          <figcaption>{label}</figcaption>
          {id === 'website' && <div className="pv-site"><div className={band}><strong>{title}</strong><span>{text}</span></div><b>Einfach mal machen</b></div>}
          {id === 'screens' && <div className="pv-screen"><div className={band}><strong>{title}</strong><span>{text}</span></div><b>16:30</b></div>}
          {id === 'kiosk' && <div className="pv-kiosk"><div className={band}><strong>{title}</strong><span>{text}</span></div><span className="pv-tile">Check in</span><span className="pv-tile">Check out</span></div>}
          {id === 'app' && <div className="pv-app"><strong>{title}</strong><span>{text}</span><small>just now</small></div>}
        </figure>
      ))}
      {!shown.length && <p className="wx-quiet">Choose where it appears</p>}
    </div>
  );
}
