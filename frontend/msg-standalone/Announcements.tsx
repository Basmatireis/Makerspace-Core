/* PROTOTYPE */
import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Button, Checkbox, ContentSwitcher, RadioButton, RadioButtonGroup, Search, Select, SelectItem, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, TableToolbar, TableToolbarContent, Tag, TextArea, TextInput } from '@carbon/react';
import { Add, Image } from '@carbon/icons-react';
import { DetailPanel } from '../src/app/components/DetailPanel';
import { DestructiveActionDialog } from '../src/app/DestructiveActionDialog';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { announcementTextColor } from '../src/features/signage/announcementLook';
import { APP_AS, AUTO, initial, KIOSK_AS, LOOK, NOW, PLACES, ROLES, say, SCREENS, SCREENS_AS, statusOf, TONES, when, type Look, type Announcement, type Lang, type Place, type Source } from './model';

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 'new' is the form of a new announcement on top of the list, otherwise the id of the open row.
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState<{ next: string | null } | null>(null);
  const go = (id: string | null) => { setDirty(false); setAsking(null); setSelectedId(id); };
  const pick = (id: string | null) => (dirty ? setAsking({ next: id }) : go(id));
  const rows = [
    ...items.map((item) => ({ id: item.id, title: item.title.de, text: item.text.de, places: placeText(item), from: item.from, until: item.until, item })),
    ...AUTO.filter(({ id, source }) => auto[source].length || id === selectedId).map((entry) => ({
      ...entry, item: null, places: PLACES.filter(({ id }) => auto[entry.source].includes(id)).map(({ label }) => label).join(' · '),
    })),
  ]
    .filter((row) => row.id === selectedId || `${row.title} ${row.text}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => ORDER[statusOf(a)] - ORDER[statusOf(b)] || a.from.localeCompare(b.from));
  const save = (item: Announcement) => {
    setItems((now) => (now.some(({ id }) => id === item.id) ? now.map((old) => (old.id === item.id ? item : old)) : [item, ...now]));
    go(item.id);
    notify({ kind: 'success', title: { planned: 'Announcement planned', live: 'Announcement saved', ended: 'Announcement stopped' }[statusOf(item)] });
  };
  const toggle = (source: Source, place: Place, on: boolean) =>
    setAuto((now) => ({ ...now, [source]: on ? [...now[source], place] : now[source].filter((id) => id !== place) }));
  const selected = rows.find(({ id }) => id === selectedId);
  const settings = (
    <section className="wx-panel mx-settings" aria-label="Automatic announcements">
      <h2>Automatic announcements</h2>
      <div className="mx-sources">{SOURCES.map(({ id: source, label, from }) => (
        <fieldset key={source}>
          <legend>{label} <span className="wx-quiet">{from}</span></legend>
          <div>
            {AUTO_PLACES.map((place) => (
              <Checkbox key={place} id={`${source}-${place}`} labelText={PLACES.find(({ id }) => id === place)!.label} checked={auto[source].includes(place)} onChange={(_, { checked }) => toggle(source, place, checked)} />
            ))}
          </div>
        </fieldset>
      ))}</div>
    </section>
  );
  let detail = null;
  if (selectedId === 'new') detail = <Editor key="new" onCancel={() => go(null)} onDirty={setDirty} onSave={save} />;
  else if (selected?.item) detail = <Editor key={selected.id} entry={selected.item} onDirty={setDirty} onSave={save} />;
  else if (selected) {
    const source = AUTO.find(({ id }) => id === selected.id)!.source;
    detail = (
      <DetailPanel>
        <p className="wx-quiet">{source === 'breaks' ? 'Text and dates come from the break in Open Days. The places count for all breaks.' : 'Text and dates come from the event. The places count for all events.'}</p>
        <div className="pv pv--row">
          {AUTO_PLACES.map((id) => {
            const on = auto[source].includes(id);
            const name = PLACES.find((place) => place.id === id)!.label;
            return (
              <figure key={id} className={on ? undefined : 'pv-off'}>
                <Checkbox id={`row-${id}`} labelText={on ? name : <s>{name}</s>} checked={on} onChange={(_, { checked }) => toggle(source, id, checked)} />
                <Preview place={id} title={selected.title} text={selected.text} look={LOOK} />
              </figure>
            );
          })}
        </div>
      </DetailPanel>
    );
  }
  const expansion = <TableRow className="mx-open"><TableCell colSpan={4}>{detail}</TableCell></TableRow>;
  const list = <div className="mx-list">
        <TableContainer>
          <TableToolbar aria-label="Announcements">
            <TableToolbarContent className="wx-toolbar">
              <Search size="lg" labelText="Search announcements" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
              <Button size="lg" renderIcon={Add} onClick={() => selectedId !== 'new' && pick('new')}>New announcement</Button>
            </TableToolbarContent>
          </TableToolbar>
          <Table aria-label="Announcements" size="xl">
            <TableHead>
              <TableRow>
                <TableHeader>Announcement</TableHeader>
                <TableHeader className="mx-col">Where</TableHeader>
                <TableHeader className="mx-col">When</TableHeader>
                <TableHeader>Status</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {selectedId === 'new' && expansion}
              {rows.map((row) => {
                const [label, type] = row.places ? STATUS[statusOf(row)] : (['Off', 'gray'] as const);
                return (
                  <Fragment key={row.id}>
                  <TableRow className="wx-row" isSelected={row.id === selectedId} onClick={() => pick(row.id === selectedId ? null : row.id)}>
                    <TableCell>
                      <span className="wx-title">
                        <span>
                          <button type="button" className="wx-name" aria-expanded={row.id === selectedId} onClick={(event) => { event.stopPropagation(); pick(row.id === selectedId ? null : row.id); }}>{row.title}</button>
                          <small>{row.item ? row.text : 'Automatic'}</small>
                          <small className="mx-narrow">{row.places}</small>
                          <small className="mx-narrow">{when(row)}</small>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="mx-col">{row.places}</TableCell>
                    <TableCell className="mx-col">{when(row)}</TableCell>
                    <TableCell><Tag size="sm" type={type}>{label}</Tag></TableCell>
                  </TableRow>
                  {row.id === selectedId && expansion}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </div>;
  return (
    <PageShell title="Announcements" width="wide">
      <div className="wx-stack">
        {settings}
        {list}
      </div>
      <DestructiveActionDialog open={asking !== null} title="Discard unsaved changes?" fate="none" confirmLabel="Discard changes" cancelLabel="Keep editing" onClose={() => setAsking(null)} onConfirm={() => go(asking?.next ?? null)}>
        <p>Your changes have not been saved.</p>
      </DestructiveActionDialog>
    </PageShell>
  );
}

/** The open row is the form: nothing to switch on first. Changes go live with Save, because half a sentence must not reach the screens. */
function Editor({ entry, onCancel, onDirty, onSave }: { entry?: Announcement; onCancel?: () => void; onDirty: (dirty: boolean) => void; onSave: (item: Announcement) => void }) {
  const [lang, setLang] = useState<Lang>('de');
  const [tried, setTried] = useState(false);
  const [value, setValue] = useState<Announcement>(() => entry ?? {
    id: `n${Date.now()}`, title: { de: '', en: '' }, text: { de: '', en: '' }, link: '', look: LOOK,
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
  const result = { ...value, screens: has('screens') && someScreens ? value.screens : [] };
  const dirty = entry
    ? JSON.stringify(result) !== JSON.stringify(entry) || (has('screens') && someScreens && !value.screens.length)
    : Boolean(value.title.de || value.title.en || value.text.de || value.text.en);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const discard = () => { setValue(entry!); setSomeScreens(entry!.screens.length > 0); setTried(false); };
  const stop = () => { put({ until: NOW }); onSave({ ...entry!, until: NOW }); };
  const submit = () => {
    setTried(true);
    if (Object.values(errors).some(Boolean)) { if (errors.title) setLang('de'); return; }
    onSave(result);
    setTried(false);
  };
  const look = (change: Partial<Look>) => put({ look: { ...value.look, ...change } });
  const title = say(value.title, lang) || 'Titel';
  return (
    <DetailPanel className="mx-form">
      {!entry && <h2>New announcement</h2>}
      <div className="mx-cols">
      <div className="mx-fields">
      <ContentSwitcher size="sm" aria-label="Language" selectedIndex={lang === 'de' ? 0 : 1} onChange={({ name }) => setLang(name as Lang)}>
        <Switch name="de" text="Deutsch" />
        <Switch name="en" text="English" />
      </ContentSwitcher>
      <TextInput id="a-title" labelText="Title" placeholder={lang === 'en' ? value.title.de : ''} value={value.title[lang]} onChange={write('title')} invalid={tried && lang === 'de' && Boolean(errors.title)} invalidText={errors.title} />
      <TextArea id="a-text" labelText="Text (optional)" rows={2} placeholder={lang === 'en' ? value.text.de : ''} value={value.text[lang]} onChange={write('text')} />
      <LookFields look={value.look} onChange={look} />
      <TextInput id="a-from" type="datetime-local" labelText="From" value={value.from} onChange={(event) => put({ from: event.target.value || NOW })} />
      <TextInput id="a-until" type="datetime-local" labelText="Until (optional)" value={value.until} onChange={(event) => put({ until: event.target.value })} invalid={tried && Boolean(errors.until)} invalidText={errors.until} />
      <TextInput id="a-link" labelText="Link (optional)" placeholder="https://…" value={value.link} onChange={(event) => put({ link: event.target.value })} />
      </div>
      <fieldset className="pv">
        <legend className="cds--label">Where</legend>
        {PLACES.map(({ id, label }) => (
          <figure key={id} className={has(id) ? undefined : 'pv-off'}>
            <Checkbox id={`a-${id}`} labelText={has(id) ? label : <s>{label}</s>} checked={has(id)} onChange={(_, { checked }) => put({ places: flip(value.places, id, checked) })} />
            <Preview place={id} title={title} text={say(value.text, lang)} look={value.look} />
            {id === 'screens' && has(id) && (
              <section className="mx-sub">
                <ShowAs id="screens" options={SCREENS_AS} value={value.look.screens} onChange={(screens) => look({ screens })} />
                <RadioButtonGroup legendText="" name="a-screens" valueSelected={someScreens ? 'some' : 'all'} onChange={(next) => setSomeScreens(next === 'some')}>
                  <RadioButton id="a-all" value="all" labelText="All screens" />
                  <RadioButton id="a-some" value="some" labelText="Only some" />
                </RadioButtonGroup>
                {someScreens && <div className="mx-options">{SCREENS.map((name) => <Checkbox key={name} id={`s-${name}`} labelText={name} checked={value.screens.includes(name)} onChange={(_, { checked }) => put({ screens: flip(value.screens, name, checked) })} />)}</div>}
                {tried && errors.screens && <p className="mx-error">{errors.screens}</p>}
              </section>
            )}
            {id === 'kiosk' && has(id) && (
              <section className="mx-sub">
                <ShowAs id="kiosk" options={KIOSK_AS} value={value.look.kiosk} onChange={(kiosk) => look({ kiosk })} />
                {value.look.kiosk === 'checkin' && <Checkbox id="k-tap" labelText="Must be tapped away" checked={value.look.mustTap} onChange={(_, { checked }) => look({ mustTap: checked })} />}
              </section>
            )}
            {id === 'app' && has(id) && (
              <section className="mx-sub">
                <ShowAs id="app" options={APP_AS} value={value.look.app} onChange={(app) => look({ app })} />
                {(value.look.app === 'banner' || value.look.app === 'dialog') && <Checkbox id="p-later" labelText="Offer “Remind me later”" checked={value.look.later} onChange={(_, { checked }) => look({ later: checked })} />}
                <div className="mx-options">{ROLES.map((name) => <Checkbox key={name} id={`r-${name}`} labelText={name} checked={value.roles.includes(name)} onChange={(_, { checked }) => put({ roles: flip(value.roles, name, checked) })} />)}</div>
                {tried && errors.roles && <p className="mx-error">{errors.roles}</p>}
              </section>
            )}
          </figure>
        ))}
        {tried && errors.places && <p className="mx-error">{errors.places}</p>}
      </fieldset>
      </div>
      {(!entry || dirty || statusOf(entry) === 'live') && (
        <div className="mx-form__actions">
          {entry && !dirty && statusOf(entry) === 'live' && <Button kind="danger--ghost" onClick={stop}>Stop now</Button>}
          <span />
          {(!entry || dirty) && (
            <div className="mx-save">
              <Button kind="secondary" onClick={entry ? discard : onCancel}>{entry ? 'Discard' : 'Cancel'}</Button>
              <Button onClick={submit}>{entry ? 'Save' : value.from > NOW ? 'Plan' : 'Show now'}</Button>
            </div>
          )}
        </div>
      )}
    </DetailPanel>
  );
}

function ShowAs<T extends string>({ id, options, value, onChange }: { id: string; options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void }) {
  return (
    <Select id={`as-${id}`} labelText="Shows as" value={value} onChange={(event) => onChange(event.target.value as T)}>
      {options.map(([key, label]) => <SelectItem key={key} value={key} text={label} />)}
    </Select>
  );
}

/** Colour and picture. The tone counts everywhere, an own colour and a picture on the website and the screens. */
function LookFields({ look, onChange }: { look: Look; onChange: (change: Partial<Look>) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const tone = TONES.find(({ id }) => id === look.tone)!;
  return (
    <fieldset className="mx-look">
      <legend className="cds--label">Look</legend>
      <div className="mx-tones">
        {TONES.map(({ id, label, color }) => (
          <button key={id} type="button" aria-pressed={look.tone === id} onClick={() => onChange({ tone: id })}><i style={{ background: color }} />{label}</button>
        ))}
      </div>
      <div className="mx-own">
        <label htmlFor="a-color">Own colour</label>
        <input id="a-color" type="color" value={look.color ?? tone.color} onChange={(event) => onChange({ color: event.target.value })} />
        {look.color && <Button kind="ghost" size="sm" onClick={() => onChange({ color: null })}>Reset</Button>}
      </div>
      <div className="mx-own">
        <span>Image</span>
        <Button kind="ghost" size="sm" renderIcon={Image} onClick={() => file.current?.click()}>{look.image ? 'Replace' : 'Choose'}</Button>
        {look.image && <Button kind="ghost" size="sm" onClick={() => onChange({ image: null })}>Remove</Button>}
        <input ref={file} hidden type="file" accept="image/*" aria-label="Background image" onChange={(event) => { const chosen = event.target.files?.[0]; if (chosen) onChange({ image: URL.createObjectURL(chosen) }); event.target.value = ''; }} />
      </div>
      <p className="wx-quiet">Own colour and image show on the website and the screens.</p>
    </fieldset>
  );
}

/** The announcement in the look of one place. */
function Preview({ place, title, text, look }: { place: Place; title: string; text: string; look: Look }) {
  const own = place === 'website' || place === 'screens';
  const color = (own && look.color) || TONES.find(({ id }) => id === look.tone)!.color;
  const style: CSSProperties = {
    backgroundColor: color, color: announcementTextColor(color) ?? '#ffffff',
    ...(own && look.image ? { backgroundImage: `linear-gradient(${color}99, ${color}99), url(${look.image})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}),
  };
  const message = <><strong>{title}</strong><span>{text}</span></>;
  const band = <div className="pv-band" style={style}>{message}</div>;
  if (place === 'website') return <div className="pv-site">{band}<b>Einfach mal machen</b></div>;
  if (place === 'screens') return <div className={`pv-screen pv-screen--${look.screens}`}>{band}{look.screens !== 'full' && <b>16:30</b>}</div>;
  if (place === 'kiosk')
    return look.kiosk === 'start'
      ? <div className="pv-kiosk">{band}<span className="pv-tile">Check in</span><span className="pv-tile">Check out</span></div>
      : <div className="pv-kiosk"><em>Hello, Alex</em>{band}{look.mustTap && <span className="pv-tile">OK</span>}</div>;
  return (
    <div className={`pv-app pv-app--${look.app}`}>
      <div style={look.app === 'banner' ? style : { borderColor: color }}>
        {message}
        {look.app !== 'bell' && look.app !== 'toast' && <small>{look.later ? 'Remind me later · ' : ''}{look.app === 'dialog' ? 'OK' : 'Close'}</small>}
      </div>
    </div>
  );
}
