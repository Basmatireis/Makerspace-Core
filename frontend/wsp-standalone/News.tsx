import { useRef, useState } from 'react';
import { Button, DatePicker, DatePickerInput, Checkbox, Modal, RadioButton, RadioButtonGroup, Search, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, TableToolbar, TableToolbarContent, Tag, TextArea, TextInput, Toggle } from '@carbon/react';
import { Add, Link as LinkIcon, ListBulleted, TextBold, TextScale } from '@carbon/icons-react';
import ReactMarkdown from 'react-markdown';
import { useNavigate, useParams } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { useNotify } from '../src/app/toasts';
import { autoBanners, POST_COLORS, translated, type Lang, type News, type Text } from './model';
import { LangSwitch, Panel, PhotoField, say, SiteFrame } from './parts';
import { useStore } from './store';

const STATUS = { draft: ['Draft', 'gray'], live: ['Online', 'green'], planned: ['Planned', 'blue'], ended: ['Ended', 'gray'] } as const;
const KIND = { post: 'Post', notice: 'Notice' } as const;

export function NewsPage() {
  const { news, saveNews, banners, set } = useStore();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<News | 'new' | null>(null);
  const rows = news.filter((entry) => `${entry.title.de} ${entry.title.en}`.toLowerCase().includes(query.trim().toLowerCase()));
  const notice = news.find((entry) => entry.kind === 'notice' && entry.status === 'live');
  // A notice wins over a break, a break over an event.
  const automatic = autoBanners.find((banner) => !banner.appears && banners[banner.source]);
  const top = notice ? { color: notice.color, title: notice.title.de, text: notice.text.de } : automatic && { color: '#f1c21b', title: automatic.title, text: automatic.text };
  const show = (entry: News) => (entry.kind === 'post' ? void navigate(`/website/news/${entry.id}`) : setOpen(entry));
  return (
    <PageShell title="Website" width="wide" breadcrumbs={[{ label: 'Website' }]}>
      <div className="wx-stack">
        <div className="wx-top">
          <span className="wx-top__label">On top of the website now</span>
          {top ? (
            <div className="site-banner" style={{ background: top.color }}><strong>{top.title}</strong><span>{top.text}</span></div>
          ) : (
            <span className="wx-quiet">Nothing</span>
          )}
          <div className="wx-auto">
            {([['breaks', 'Breaks as banner', 'From Open Days'], ['events', 'Events as banner', 'From events with a public page']] as const).map(([source, label, from]) => (
              <div key={source}>
                <Toggle id={`auto-${source}`} size="sm" labelText={label} labelA="Off" labelB="On" toggled={banners[source]} onToggle={(on) => set((now) => ({ banners: { ...now.banners, [source]: on } }))} />
                {banners[source] ? (
                  <ul>{autoBanners.filter((banner) => banner.source === source).map((banner) => <li key={banner.id}><span>{banner.name}<small>{banner.when}</small></span><span className="wx-quiet">{banner.appears ? `from ${banner.appears}` : banner === automatic && !notice ? 'now' : 'waiting'}</span></li>)}</ul>
                ) : <p className="wx-quiet">{from}</p>}
              </div>
            ))}
          </div>
        </div>
        <TableContainer>
          <TableToolbar aria-label="News">
            <TableToolbarContent className="wx-toolbar">
              <Search size="lg" labelText="Search news" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
              <Button kind="secondary" size="lg" renderIcon={Add} onClick={() => setOpen('new')}>New notice</Button>
              <Button size="lg" renderIcon={Add} onClick={() => void navigate('/website/news/new')}>New post</Button>
            </TableToolbarContent>
          </TableToolbar>
          <Table aria-label="News" size="xl">
            <TableHead>
              <TableRow>
                <TableHeader>Title</TableHeader>
                <TableHeader>Status</TableHeader>
                <TableHeader className="wx-date">Date</TableHeader>
                <TableHeader className="wx-wide">Languages</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((entry) => {
                const [label, type] = STATUS[entry.status];
                return (
                  <TableRow key={entry.id} className="wx-row" onClick={() => show(entry)}>
                    <TableCell>
                      <span className="wx-title">
                        <i className="wx-chip" style={{ background: entry.color }} />
                        <span>
                          <button type="button" className="wx-name" onClick={(event) => { event.stopPropagation(); show(entry); }}>{entry.title.de || 'Untitled'}</button>
                          <small>{KIND[entry.kind]}{entry.screens ? ', also on the screens' : ''}</small>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell><Tag size="sm" type={type}>{label}</Tag></TableCell>
                    <TableCell className="wx-date">{entry.until ? `${entry.from} – ${entry.until}` : entry.from}</TableCell>
                    <TableCell className="wx-wide">{translated(entry.title) && translated(entry.text) && translated(entry.body) ? 'German, English' : 'German'}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
      {open && (
        <NoticeDialog
          entry={open === 'new' ? undefined : open}
          onClose={() => setOpen(null)}
          onSave={(entry) => { saveNews(entry); setOpen(null); }}
        />
      )}
    </PageShell>
  );
}

function NoticeDialog({ entry, onClose, onSave }: { entry?: News; onClose: () => void; onSave: (entry: News) => void }) {
  const [lang, setLang] = useState<Lang>('de');
  const [value, setValue] = useState<News>(entry ?? {
    id: `n${Date.now()}`, kind: 'notice', status: 'live', from: 'Now', until: '10 Jan 2027', color: '#f1c21b', image: null, link: '',
    title: { de: '', en: '' }, text: { de: '', en: '' }, body: { de: '', en: '' }, button: { de: '', en: '' }, screens: false,
  });
  const edit = (key: 'title' | 'text') => (event: { target: { value: string } }) => setValue({ ...value, [key]: { ...value[key], [lang]: event.target.value } });
  return (
    <Modal
      open size="sm"
      modalHeading={entry ? 'Edit notice' : 'New notice'}
      primaryButtonText={entry ? 'Save' : 'Put online'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={!value.title.de.trim()}
      onRequestClose={onClose} onRequestSubmit={() => onSave(value)}
    >
      <Stack gap={6}>
        <div className="site-banner" style={{ background: value.color }}>
          <strong>{say(value.title, lang) || 'Titel'}</strong>
          <span>{say(value.text, lang) || 'Kurzer Text daneben'}</span>
        </div>
        <LangSwitch lang={lang} onChange={setLang} missing={lang === 'de' && value.title.de !== '' && !translated(value.title)} />
        <TextInput id="notice-title" labelText="Title" placeholder={lang === 'en' ? value.title.de : ''} value={value.title[lang]} onChange={edit('title')} />
        <TextArea id="notice-text" labelText="Text" rows={2} placeholder={lang === 'en' ? value.text.de : ''} value={value.text[lang]} onChange={edit('text')} />
        <TextInput id="notice-until" labelText="Until" value={value.until ?? ''} onChange={(event) => setValue({ ...value, until: event.target.value })} />
        <Checkbox id="notice-screens" labelText="Also show it on the screens in the makerspace" checked={value.screens ?? false} onChange={(_, { checked }) => setValue({ ...value, screens: checked })} />
      </Stack>
    </Modal>
  );
}

const EMPTY: News = {
  id: '', kind: 'post', status: 'draft', from: 'Not published', color: '#3ddbd9', image: null, link: '',
  title: { de: '', en: '' }, text: { de: '', en: '' }, body: { de: '', en: '' }, button: { de: '', en: '' },
};
/** A textarea as tall as its text, so that the page looks like the page of the website. */
function Inline({ value, placeholder, className, label, onChange }: { value: string; placeholder: string; className: string; label: string; onChange: (value: string) => void }) {
  return (
    <span className={`site-input ${className}`} data-value={value || placeholder}>
      <textarea aria-label={label} rows={1} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </span>
  );
}

export function PostPage() {
  const { id = 'new' } = useParams();
  const { news } = useStore();
  const entry = news.find((item) => item.id === id);
  return <PostEditor key={id} loaded={entry ?? { ...EMPTY, id: id === 'new' ? `p${Date.now()}` : id }} />;
}

function PostEditor({ loaded }: { loaded: News }) {
  const { saveNews } = useStore();
  const navigate = useNavigate();
  const notify = useNotify();
  const [post, setPost] = useState(loaded);
  const [lang, setLang] = useState<Lang>('de');
  const [writing, setWriting] = useState(false);
  const [when, setWhen] = useState<'now' | 'at'>('now');
  const [asking, setAsking] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const put = (key: 'title' | 'text' | 'body' | 'button') => (value: string) => setPost((now) => ({ ...now, [key]: { ...now[key], [lang]: value } }));
  const hint = (value: Text, fallback: string) => (lang === 'en' && value.de ? value.de : fallback);
  const save = (status: News['status'], from: string) => {
    saveNews({ ...post, status, from });
    notify({ kind: 'success', title: status === 'draft' ? 'Draft saved' : status === 'planned' ? 'Post planned' : 'Post is online' });
    void navigate('/website/news');
  };
  const wrap = (before: string, after = '') => {
    const field = area.current;
    if (!field) return;
    const { selectionStart: start, selectionEnd: end, value } = field;
    put('body')(`${value.slice(0, start)}${before}${value.slice(start, end)}${after}${value.slice(end)}`);
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(start + before.length, end + before.length); });
  };
  const online = loaded.status !== 'draft';
  return (
    <PageShell
      title={loaded.title.de || 'New post'} width="wide"
      breadcrumbs={[{ label: 'Website', to: '/website/news' }]}
      actions={
        <>
          {!online && <Button kind="tertiary" disabled={!post.title.de.trim()} onClick={() => save('draft', 'Not published')}>Save draft</Button>}
          {online ? <Button onClick={() => save(post.status, post.from)}>Save</Button> : <Button disabled={!post.title.de.trim()} onClick={() => setAsking(true)}>Publish</Button>}
        </>
      }
    >
      <div className="wx-editor">
        <SiteFrame path="/aktuelles/…" bar={<LangSwitch lang={lang} onChange={setLang} missing={lang === 'de' && post.title.de !== '' && !(translated(post.title) && translated(post.text) && translated(post.body))} />}>
          <div className="site-post__cover" style={post.image ? { backgroundImage: `url(${post.image})` } : { background: post.color }} />
          <div className="site-post">
            <p className="site-path">{post.from === 'Not published' ? 'Heute' : post.from}</p>
            <Inline className="site-h1" label="Title" value={post.title[lang]} placeholder={hint(post.title, 'Titel')} onChange={put('title')} />
            <Inline className="site-lead" label="Short text" value={post.text[lang]} placeholder={hint(post.text, 'Ein, zwei Sätze. Stehen auch in der Übersicht.')} onChange={put('text')} />
            {writing ? (
              <div className="site-body-edit">
                <div className="site-tools">
                  <Button hasIconOnly size="sm" kind="ghost" iconDescription="Heading" renderIcon={TextScale} onClick={() => wrap('## ')} />
                  <Button hasIconOnly size="sm" kind="ghost" iconDescription="Bold" renderIcon={TextBold} onClick={() => wrap('**', '**')} />
                  <Button hasIconOnly size="sm" kind="ghost" iconDescription="List" renderIcon={ListBulleted} onClick={() => wrap('- ')} />
                  <Button hasIconOnly size="sm" kind="ghost" iconDescription="Link" renderIcon={LinkIcon} onClick={() => wrap('[', '](https://)')} />
                  <Button size="sm" kind="ghost" onClick={() => setWriting(false)}>Done</Button>
                </div>
                <textarea ref={area} autoFocus aria-label="Text" rows={14} value={post.body[lang]} placeholder={hint(post.body, 'Text')} onChange={(event) => put('body')(event.target.value)} />
              </div>
            ) : (
              <button type="button" className="site-body" onClick={() => setWriting(true)}>
                {say(post.body, lang) ? <ReactMarkdown allowedElements={['p', 'h2', 'h3', 'ul', 'ol', 'li', 'strong', 'em', 'blockquote']} unwrapDisallowed>{say(post.body, lang)}</ReactMarkdown> : <p className="site-empty">Click to write the text</p>}
              </button>
            )}
            {(post.link || post.button[lang]) && <span className="site-button">{say(post.button, lang) || 'Mehr dazu'}</span>}
          </div>
        </SiteFrame>
        <aside className="wx-stack">
          <Panel title="Picture">
            <PhotoField value={post.image} label="Add a picture" onChange={(image) => setPost({ ...post, image })} />
            <fieldset className="wx-swatches">
              <legend className="cds--label">Colour without a picture</legend>
              {POST_COLORS.map((color) => (
                <button key={color.hex} type="button" aria-label={color.name} aria-pressed={post.color === color.hex} style={{ background: color.hex }} onClick={() => setPost({ ...post, color: color.hex })} />
              ))}
            </fieldset>
          </Panel>
          <Panel title="Button">
            <TextInput id="post-link" labelText="Leads to" helperText="Empty: no button" placeholder="/kalender or https://…" value={post.link} onChange={(event) => setPost({ ...post, link: event.target.value })} />
            {post.link && <TextInput id="post-button" labelText="Text on it" placeholder={hint(post.button, 'Mehr dazu')} value={post.button[lang]} onChange={(event) => put('button')(event.target.value)} />}
          </Panel>
          {online && (
            <Panel title="Online">
              <p>{post.status === 'planned' ? `Appears on ${post.from}` : `Since ${post.from}`}</p>
              <Button size="md" kind="tertiary" onClick={() => save('draft', 'Not published')}>Take offline</Button>
            </Panel>
          )}
        </aside>
      </div>
      {asking && (
        <Modal open size="xs" modalHeading="Publish" primaryButtonText={when === 'now' ? 'Publish now' : 'Plan'} secondaryButtonText="Cancel" onRequestClose={() => setAsking(false)} onRequestSubmit={() => (when === 'now' ? save('live', '25 Dec 2026') : save('planned', '4 Jan 2027'))}>
          <Stack gap={5}>
            <RadioButtonGroup legendText="When" name="when" orientation="vertical" valueSelected={when} onChange={(value) => setWhen(value as 'now' | 'at')}>
              <RadioButton id="when-now" value="now" labelText="Now" />
              <RadioButton id="when-at" value="at" labelText="Later" />
            </RadioButtonGroup>
            {when === 'at' && (
              <DatePicker datePickerType="single" dateFormat="d.m.Y"><DatePickerInput id="when-date" labelText="Date" placeholder="04.01.2027" /></DatePicker>
            )}
          </Stack>
        </Modal>
      )}
    </PageShell>
  );
}
