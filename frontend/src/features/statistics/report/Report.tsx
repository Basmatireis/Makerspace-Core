/* eslint-disable jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- clicking a block on the page is a shortcut for the mouse; the structure list does the same with the keyboard */
// A report is built from blocks, like the PDF templates: structure on the left, the pages in the middle, the chosen block on the right.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button,
  Checkbox,
  CheckboxGroup,
  IconButton,
  InlineLoading,
  MenuButton,
  MenuItem,
  MenuItemDivider,
  Modal,
  Tag,
  TextArea,
  TextInput,
  Toggle,
} from '@carbon/react';
import {
  Add,
  ArrowDown,
  ArrowUp,
  ChartColumn,
  Copy,
  Draggable,
  Heading,
  Image,
  Report as ReportIcon,
  List,
  ArrowsHorizontal,
  Redo,
  Subtract,
  TextFont,
  TrashCan,
  Undo,
  WarningAlt,
  ZoomIn,
  ZoomOut,
} from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createStatisticsReportTemplate,
  deleteStatisticsReportTemplate,
  updateStatisticsReportTemplate,
} from '../../../api/generated/statistics/statistics';
import type { StatisticsReportTemplateList } from '../../../api/generated/models';
import { useNotify } from '../../../app/toasts';
import { MEASURES, measure } from '../compute';
import { Pick } from '../parts';
import { csvOf, pdfOf, saveFile, slug, zipOf } from '../files';
import { statisticsKeys } from '../queries';
import { useCurrentUser } from '../../auth/auth';
import { hasPermission, PermissionId } from '../../auth/permissions';
import { useStats, type Numbers } from '../store';
import { AddDialog } from './AddDialog';
import { BlockView, fillIn, rowsOf } from './BlockView';
import {
  BLOCKS,
  BUILTIN,
  FORMATS,
  SHARE,
  formatOf,
  newBlock,
  pictureOfId,
  PICTURES,
  VARIABLES,
  type Block,
  type BlockType,
  type Doc,
  type Template,
} from './model';
import { pagesOf, rowsIn } from './pages';
import { pictureOf } from './picture';
import { turned } from './words';

const ICONS: Record<BlockType, typeof Heading> = {
  title: Image,
  heading: Heading,
  text: TextFont,
  summary: ReportIcon,
  figures: List,
  chart: ChartColumn,
  divider: Subtract,
  break: ArrowsHorizontal,
};
const WIDTHS = [
  { id: 'full', label: 'Full width' },
  { id: 'half', label: 'Half' },
  { id: 'third', label: 'A third' },
];
const SIZES = [
  { id: 'short', label: 'Low' },
  { id: 'normal', label: 'Medium' },
  { id: 'tall', label: 'High' },
  { id: 'page', label: 'Fill the page' },
];
const errorMessage = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'The request failed. Try again.';
const insert = (blocks: Block[], to: number, block: Block) => [...blocks.slice(0, to), block, ...blocks.slice(to)];
const nameOf = (block: Block) =>
  block.type === 'chart'
    ? block.text || pictureOfId(block.picture)?.label || 'Picture'
    : block.type === 'figures'
      ? block.measures.map((id) => measure(id).label).join(', ')
      : (['heading', 'text', 'title'].includes(block.type) && block.text) ||
        BLOCKS.find((item) => item.id === block.type)!.label;

export function Report() {
  const stats = useStats();
  const {
    templates,
    reports,
    setReports,
    data,
    now,
    then,
    shift,
    range,
    compare,
    filter,
    period,
    periodName,
    seesVisitors,
    brand,
  } = stats;
  const notify = useNotify();
  const queryClient = useQueryClient();
  const canSave = hasPermission(useCurrentUser(), PermissionId.statisticsreportsmanage);
  const template = templates.find((item) => item.id === reports.open) ?? BUILTIN[0];
  const doc = reports.drafts[template.id] ?? template.doc;
  const edited = Boolean(reports.drafts[template.id]);
  const mine = template.kind !== 'builtin';
  const format = formatOf(doc.format);
  const [chosen, setChosen] = useState<string | null>(null);
  const block = doc.blocks.find((item) => item.id === chosen);
  const [past, setPast] = useState<Doc[]>([]);
  const [future, setFuture] = useState<Doc[]>([]);
  const last = useRef({ what: '', at: 0 });
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'new' | 'rename' | 'delete'; name: string } | null>(null);
  const [busy, setBusy] = useState('');

  // Typing changes the report but not the numbers: the pictures are only drawn again when theirs change.
  const numbers = useMemo<Numbers>(
    () => ({ data, now, then, shift, range, compare, filter, period, periodName, seesVisitors, brand }),
    [data, now, then, shift, range, compare, filter, period, periodName, seesVisitors, brand],
  );
  const tables = useRef<Record<string, NonNullable<ReturnType<typeof rowsOf>>>>({});
  const collect = useCallback((id: string, rows: NonNullable<ReturnType<typeof rowsOf>>) => {
    tables.current[id] = rows;
  }, []);
  const [adding, setAdding] = useState(false);
  const put = (next: Doc) => setReports((all) => ({ ...all, drafts: { ...all.drafts, [template.id]: next } }));
  /** Typing in one field is one step back, not one per letter. */
  const edit = (patch: Partial<Doc>, what = '') => {
    const now = Date.now();
    if (!what || last.current.what !== what || now - last.current.at > 1500) setPast((all) => [...all.slice(-49), doc]);
    last.current = { what, at: now };
    setFuture([]);
    put({ ...doc, ...patch });
  };
  const change = (patch: Partial<Block>, what = '') =>
    block &&
    edit(
      { blocks: doc.blocks.map((item) => (item.id === block.id ? { ...item, ...patch } : item)) },
      what && block.id + what,
    );
  const undo = () => {
    const back = past[past.length - 1];
    if (back) {
      setPast(past.slice(0, -1));
      setFuture([doc, ...future]);
      put(back);
    }
  };
  const redo = () => {
    const next = future[0];
    if (next) {
      setFuture(future.slice(1));
      setPast([...past, doc]);
      put(next);
    }
  };
  const open = (id: string) => {
    setReports((all) => ({ ...all, open: id }));
    setChosen(null);
    setPast([]);
    setFuture([]);
  };
  const at = doc.blocks.findIndex((item) => item.id === chosen);
  const add = (type: BlockType, patch: Partial<Block> = {}) => {
    setAdding(false);
    const made = newBlock(type, type === 'heading' ? { text: doc.lang === 'de' ? 'Überschrift' : 'Heading' } : patch);
    const to = at < 0 ? doc.blocks.length : at + 1;
    edit({ blocks: insert(doc.blocks, to, made) });
    setChosen(made.id);
  };
  const move = (id: string, to: number) => {
    const from = doc.blocks.findIndex((item) => item.id === id);
    if (from < 0 || to < 0 || to >= doc.blocks.length || from === to) return;
    edit({
      blocks: insert(
        doc.blocks.filter((item) => item.id !== id),
        to,
        doc.blocks[from],
      ),
    });
  };
  const remove = () => {
    edit({ blocks: doc.blocks.filter((item) => item.id !== chosen) });
    setChosen(doc.blocks[at + 1]?.id ?? doc.blocks[at - 1]?.id ?? null);
  };
  const without = <T,>(all: Record<string, T>, id: string) =>
    Object.fromEntries(Object.entries(all).filter(([key]) => key !== id));
  const forget = (id: string, next: string) =>
    setReports((all) => ({
      locals: all.locals.filter((item) => item.id !== id),
      drafts: without(all.drafts, id),
      open: next,
    }));
  const write = useMutation({
    mutationFn: async (ask: {
      kind: 'new' | 'save' | 'rename' | 'delete';
      name: string;
      template: Template;
      doc: Doc;
    }) => {
      const { template: old, name } = ask;
      const keep = (change: (items: StatisticsReportTemplateList['items']) => StatisticsReportTemplateList['items']) =>
        queryClient.setQueryData<StatisticsReportTemplateList>(statisticsKeys.templates(), (list) => ({
          items: change(list?.items ?? []),
        }));
      if (ask.kind === 'new') {
        const made = await createStatisticsReportTemplate({ name, document: ask.doc });
        keep((items) => [...items, made]);
        forget(old.id, made.id);
        return 'Template saved';
      }
      if (ask.kind === 'delete') {
        await deleteStatisticsReportTemplate(old.id, { expectedVersion: old.version ?? 0 });
        forget(old.id, BUILTIN[0].id);
        keep((items) => items.filter((item) => item.id !== old.id));
        return 'Template deleted';
      }
      const made = await updateStatisticsReportTemplate(old.id, {
        name,
        document: ask.kind === 'save' ? ask.doc : old.doc,
        expectedVersion: old.version ?? 0,
      });
      keep((items) => items.map((item) => (item.id === made.id ? made : item)));
      if (ask.kind === 'save') setReports((all) => ({ ...all, drafts: without(all.drafts, old.id) }));
      return ask.kind === 'save' ? 'Template saved' : 'Template renamed';
    },
    onSuccess: (title) => {
      setDialog(null);
      setPast([]);
      setFuture([]);
      notify({ kind: 'success', title });
    },
    onError: (error) => {
      notify({ kind: 'error', title: 'Not saved', subtitle: errorMessage(error) });
      void queryClient.invalidateQueries({ queryKey: statisticsKeys.templates() });
    },
  });
  const save = () => {
    if (template.kind === 'saved') write.mutate({ kind: 'save', name: template.name, template, doc });
    else setDialog({ kind: 'new', name: template.kind === 'local' ? template.name : `${template.name} (own)` });
  };
  const confirm = () => {
    if (!dialog) return;
    const name = dialog.name.trim();
    if (template.kind === 'saved' || dialog.kind === 'new') {
      write.mutate({ kind: dialog.kind, name, template, doc });
      return;
    }
    if (dialog.kind === 'rename')
      setReports((all) => ({
        ...all,
        locals: all.locals.map((item) => (item.id === template.id ? { ...item, name } : item)),
      }));
    else forget(template.id, BUILTIN[0].id);
    setDialog(null);
  };

  // Pages: the rows are measured once unseen, then dealt out, so another format breaks the pages anew.
  const rows = rowsIn(doc.blocks);
  const ruler = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<number[]>([]);
  const inner = format.width - 2 * format.margin;
  const gap = Math.round(format.text * 1.5);
  const foot = doc.footer ? 28 : 0;
  useLayoutEffect(() => {
    const node = ruler.current;
    if (!node) return;
    const read = () => {
      const next = [...node.children].map((child) => Math.ceil((child as HTMLElement).offsetHeight));
      setHeights((old) =>
        old.length === next.length && old.every((value, index) => value === next[index]) ? old : next,
      );
    };
    read();
    const observer = new ResizeObserver(read);
    [...node.children].forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  });
  const { pages, tooTall } = pagesOf(rows, heights, format.height - 2 * format.margin - foot, gap);
  const stage = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState(700);
  const [zoom, setZoom] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSpace(entry.contentRect.width));
    if (stage.current) observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  const scale = zoom ?? Math.min(1, space / format.width);
  const pageRefs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    if (chosen) stage.current?.querySelector(`[data-block="${chosen}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [chosen]);

  const file = slug(template.name) + `-${stats.range.from}-${stats.range.to}`;
  const failed = () =>
    notify({ kind: 'error', title: 'Not downloaded', subtitle: 'The browser could not draw the pages.' });
  const picture = async (kind: 'pdf' | 'png') => {
    setBusy(kind === 'pdf' ? 'Making the PDF' : 'Making the picture');
    try {
      const made = [];
      for (const node of pageRefs.current.slice(0, pages.length))
        if (node)
          made.push(
            await pictureOf(
              node,
              format.width,
              format.height,
              kind === 'pdf' ? Math.max(1920, Math.round(format.width * 2.2)) : format.pixels,
              kind === 'pdf' ? 'image/jpeg' : 'image/png',
            ),
          );
      const [width, height] = format.print ?? [format.width, format.height];
      if (kind === 'pdf')
        saveFile(
          `${file}.pdf`,
          await pdfOf(made.map((item) => ({ jpeg: item.blob, width, height, pixels: item.pixels }))),
        );
      else if (made.length === 1) saveFile(`${file}.png`, made[0].blob);
      else
        saveFile(
          `${file}.zip`,
          await zipOf(made.map((item, index) => ({ name: `${file}-${index + 1}.png`, data: item.blob }))),
        );
    } catch {
      failed();
    } finally {
      setBusy('');
    }
  };
  const csv = () => {
    const all: (string | number)[][] = [];
    for (const item of doc.blocks) {
      const table = item.type === 'chart' ? tables.current[item.id] : rowsOf(item, doc.lang, numbers);
      if (!table) continue;
      if (all.length) all.push([]);
      all.push([table.title], ...(table.head.some(Boolean) ? [table.head] : []), ...table.rows);
    }
    saveFile(`${file}.csv`, csvOf(all));
  };

  const row = (items: Block[], live: boolean) => (
    <div
      key={items[0].id}
      className={`rp-row${items.some((item) => (item.type === 'chart' || (item.type === 'title' && item.cover)) && item.size === 'page') ? ' rp-row--fill' : ''}`}
    >
      {items.map((item) => {
        const view = <BlockView block={item} lang={doc.lang} stats={numbers} collect={live ? collect : undefined} />;
        const style = {
          width:
            item.width === 'full'
              ? '100%'
              : `calc(${SHARE[item.width] * 100}% - ${item.width === 'half' ? gap / 2 : (gap * 2) / 3}px)`,
        };
        return live ? (
          <div
            key={item.id}
            data-block={item.id}
            className={item.id === chosen ? 'rp-block is-on' : 'rp-block'}
            style={style}
            onClick={(event) => {
              event.stopPropagation();
              setChosen(item.id);
            }}
          >
            <div inert className="rp-block__in">
              {view}
            </div>
          </div>
        ) : (
          <div key={item.id} className="rp-block" style={style}>
            <div className="rp-block__in">{view}</div>
          </div>
        );
      })}
    </div>
  );
  const filled = (item: Block) =>
    item.text.includes('{{') ? { ...item, text: fillIn(item.text, doc.lang, numbers) } : item;
  const page = `rp-page${doc.dark ? ' rp-page--dark' : ''}`;
  const own = templates.filter((item) => item.kind !== 'builtin');
  const measures = MEASURES.filter((item) => seesVisitors || item.source !== 'days');
  return (
    <div className="rp">
      <div className="rp-bar">
        <MenuButton kind="ghost" size="md" label={template.name} menuAlignment="bottom-start" className="rp-bar__name">
          {[
            ...(own.length
              ? [
                  ...own.map((item) => <MenuItem key={item.id} label={item.name} onClick={() => open(item.id)} />),
                  <MenuItemDivider key="line" />,
                ]
              : []),
            ...BUILTIN.map((item) => (
              <MenuItem
                key={item.id}
                label={item.note ? `${item.name}: ${item.note}` : item.name}
                onClick={() => open(item.id)}
              />
            )),
            <MenuItemDivider key="line2" />,
            <MenuItem
              key="empty"
              label="New, empty"
              onClick={() => {
                const id = `new-${Date.now()}`;
                setReports((all) => ({
                  ...all,
                  locals: [
                    ...all.locals,
                    {
                      id,
                      name: 'New report',
                      kind: 'local',
                      doc: {
                        format: 'a4',
                        lang: 'de',
                        dark: false,
                        footer: true,
                        blocks: [newBlock('title', { cover: true })],
                      },
                    },
                  ],
                  open: id,
                }));
                setChosen(null);
                setPast([]);
                setFuture([]);
              }}
            />,
          ]}
        </MenuButton>
        {(edited || template.kind === 'local') && (
          <Tag size="sm" type="blue">
            Not saved
          </Tag>
        )}
        <div className="st-row rp-bar__end">
          {busy && <InlineLoading description={busy} />}
          <IconButton kind="ghost" size="md" label="Undo" align="bottom" disabled={!past.length} onClick={undo}>
            <Undo />
          </IconButton>
          <IconButton kind="ghost" size="md" label="Redo" align="bottom" disabled={!future.length} onClick={redo}>
            <Redo />
          </IconButton>
          <MenuButton kind="ghost" size="md" label="Template" menuAlignment="bottom-end">
            {[
              ...(canSave
                ? [<MenuItem key="as" label="Save as new…" onClick={() => setDialog({ kind: 'new', name: '' })} />]
                : []),
              <MenuItem
                key="back"
                label="Discard changes"
                disabled={!edited}
                onClick={() => {
                  setReports((all) => ({ ...all, drafts: without(all.drafts, template.id) }));
                  setChosen(null);
                  setPast([]);
                  setFuture([]);
                }}
              />,
              <MenuItem
                key="name"
                label="Rename…"
                disabled={!mine || (template.kind === 'saved' && !canSave)}
                onClick={() => setDialog({ kind: 'rename', name: template.name })}
              />,
              <MenuItem
                key="delete"
                label="Delete…"
                kind="danger"
                disabled={!mine || (template.kind === 'saved' && !canSave)}
                onClick={() => setDialog({ kind: 'delete', name: template.name })}
              />,
            ]}
          </MenuButton>
          {canSave && (
            <Button
              kind="tertiary"
              size="md"
              disabled={(!edited && template.kind !== 'local') || write.isPending}
              onClick={save}
            >
              Save
            </Button>
          )}
          <MenuButton size="md" label="Download" menuAlignment="bottom-end" disabled={Boolean(busy)}>
            <MenuItem label="PDF" onClick={() => void picture('pdf')} />
            <MenuItem
              label={pages.length > 1 ? `PNG, ${pages.length} pictures` : 'PNG'}
              onClick={() => void picture('png')}
            />
            <MenuItem label="Data as CSV" onClick={csv} />
          </MenuButton>
        </div>
      </div>
      <div className="rp-body">
        <aside className="rp-side" aria-label="Structure">
          <div className="rp-side__head">
            <h2>Structure</h2>
            <Button kind="ghost" size="sm" renderIcon={Add} onClick={() => setAdding(true)}>
              Add
            </Button>
          </div>
          <ul className="rp-tree">
            <li>
              <button type="button" aria-pressed={!block} onClick={() => setChosen(null)}>
                <span>Page</span>
                <small>{format.label}</small>
              </button>
            </li>
            {doc.blocks.map((item, index) => {
              const Icon = ICONS[item.type];
              return (
                <li
                  key={item.id}
                  draggable
                  className={over === item.id && dragged !== item.id ? 'is-over' : undefined}
                  onDragStart={(event) => {
                    setDragged(item.id);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', item.id);
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setOver(item.id);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragged) move(dragged, index);
                    setDragged(null);
                    setOver(null);
                  }}
                  onDragEnd={() => {
                    setDragged(null);
                    setOver(null);
                  }}
                >
                  <button
                    type="button"
                    aria-pressed={item.id === chosen}
                    title={nameOf(filled(item))}
                    onClick={() => setChosen(item.id)}
                    onKeyDown={(event) => {
                      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                        event.preventDefault();
                        move(item.id, index + (event.key === 'ArrowUp' ? -1 : 1));
                      }
                    }}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span>{nameOf(filled(item))}</span>
                    {tooTall.includes(item.id) ? (
                      <WarningAlt size={16} aria-label="Taller than the page" />
                    ) : (
                      <Draggable size={16} aria-hidden="true" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
        <div className="rp-stage">
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a click beside the blocks deselects; the list at the left does the same by keyboard */}
          <div
            className="rp-stage__scroll"
            role="region"
            aria-label="Pages"
            tabIndex={0}
            onClick={() => setChosen(null)}
          >
            <div ref={stage}>
              {pages.map((items, index) => (
                <div
                  key={index}
                  className="rp-sheet"
                  style={{ width: format.width * scale, height: format.height * scale }}
                >
                  <article
                    ref={(node) => {
                      pageRefs.current[index] = node;
                    }}
                    className={page}
                    lang={doc.lang}
                    aria-label={`Page ${index + 1}`}
                    style={
                      {
                        width: format.width,
                        height: format.height,
                        padding: format.margin,
                        fontSize: format.text,
                        gap,
                        transform: `scale(${scale})`,
                        '--margin': `${format.margin}px`,
                      } as React.CSSProperties
                    }
                  >
                    {items.map((item) => row(item, true))}
                    {doc.footer && (
                      <footer style={{ insetInline: format.margin, insetBlockEnd: format.margin * 0.5 }}>
                        <span>{brand.name}</span>
                        <span>
                          {index + 1} / {pages.length}
                        </span>
                      </footer>
                    )}
                  </article>
                </div>
              ))}
            </div>
          </div>
          <div className="rp-ruler" aria-hidden="true" inert>
            <div
              ref={ruler}
              className={page}
              style={{ width: inner, fontSize: format.text, '--margin': `${format.margin}px` } as React.CSSProperties}
            >
              {rows.map((items) => row(items, false))}
            </div>
          </div>
          <div className="rp-zoom">
            <span>
              {format.label}, {format.note} · {pages.length} {pages.length === 1 ? 'page' : 'pages'}
            </span>
            <IconButton
              kind="ghost"
              size="sm"
              label="Smaller"
              align="top"
              onClick={() => setZoom(Math.max(0.25, scale - 0.15))}
            >
              <ZoomOut />
            </IconButton>
            <button type="button" className="st-link" onClick={() => setZoom(null)} title="Fit the width">
              {Math.round(scale * 100)} %
            </button>
            <IconButton
              kind="ghost"
              size="sm"
              label="Larger"
              align="top-end"
              onClick={() => setZoom(Math.min(2, scale + 0.15))}
            >
              <ZoomIn />
            </IconButton>
          </div>
        </div>
        <aside className="rp-side rp-props" aria-label="Properties">
          <div className="rp-side__head">
            <h2>{block ? BLOCKS.find((item) => item.id === block.type)!.label : 'Page'}</h2>
            {block && (
              <div className="st-row">
                <IconButton
                  kind="ghost"
                  size="sm"
                  label="Up"
                  align="bottom"
                  disabled={at === 0}
                  onClick={() => move(block.id, at - 1)}
                >
                  <ArrowUp />
                </IconButton>
                <IconButton
                  kind="ghost"
                  size="sm"
                  label="Down"
                  align="bottom"
                  disabled={at === doc.blocks.length - 1}
                  onClick={() => move(block.id, at + 1)}
                >
                  <ArrowDown />
                </IconButton>
                <IconButton
                  kind="ghost"
                  size="sm"
                  label="Duplicate"
                  align="bottom"
                  onClick={() => {
                    const made = { ...block, id: newBlock(block.type).id };
                    edit({ blocks: insert(doc.blocks, at + 1, made) });
                    setChosen(made.id);
                  }}
                >
                  <Copy />
                </IconButton>
                <IconButton kind="ghost" size="sm" label="Remove" align="bottom-end" onClick={remove}>
                  <TrashCan />
                </IconButton>
              </div>
            )}
          </div>
          {!block ? (
            <div className="rp-form">
              <Pick
                id="rp-format"
                label="Format"
                items={FORMATS.map((item) => ({ id: item.id, label: `${item.label} (${item.note})` }))}
                value={doc.format}
                onChange={(id) => {
                  edit({ format: id as Doc['format'] });
                  setZoom(null);
                }}
              />
              <Pick
                id="rp-lang"
                label="Language"
                items={[
                  { id: 'de', label: 'German' },
                  { id: 'en', label: 'English' },
                ]}
                value={doc.lang}
                onChange={(id) =>
                  edit({
                    lang: id as Doc['lang'],
                    blocks: doc.blocks.map((item) =>
                      ['heading', 'title'].includes(item.type)
                        ? { ...item, text: turned(item.text, id as Doc['lang']) }
                        : item,
                    ),
                  })
                }
              />
              <Pick
                id="rp-ground"
                label="Background"
                items={[
                  { id: 'light', label: 'White' },
                  { id: 'dark', label: 'Dark' },
                ]}
                value={doc.dark ? 'dark' : 'light'}
                onChange={(id) => edit({ dark: id === 'dark' })}
              />
              <Toggle
                id="rp-footer"
                size="sm"
                labelText="Footer with page number"
                labelA="Off"
                labelB="On"
                toggled={doc.footer}
                onToggle={(footer) => edit({ footer })}
              />
              <p className="st-quiet">
                Period, comparison and filters come from the top of the page. Language changes names and numbers, not
                your own text.
              </p>
            </div>
          ) : (
            <div className="rp-form" key={block.id}>
              {(block.type === 'heading' || block.type === 'title') && (
                <TextInput
                  id="rp-text"
                  labelText="Text"
                  value={block.text}
                  onChange={(event) => change({ text: event.target.value }, 'text')}
                />
              )}
              {block.type === 'text' && (
                <TextArea
                  id="rp-text"
                  labelText="Text"
                  rows={7}
                  value={block.text}
                  onChange={(event) => change({ text: event.target.value }, 'text')}
                />
              )}
              {['heading', 'title', 'text'].includes(block.type) && (
                <Pick
                  id="rp-value"
                  label="Insert a value"
                  items={[{ id: '', label: 'Choose' }, ...VARIABLES, ...measures]}
                  value=""
                  onChange={(id) => {
                    if (!id) return;
                    const field = document.getElementById('rp-text') as HTMLTextAreaElement | null;
                    const cut = field?.selectionStart ?? block.text.length;
                    change({ text: `${block.text.slice(0, cut)}{{${id}}}${block.text.slice(cut)}` });
                  }}
                />
              )}
              {block.type === 'title' && (
                <>
                  <Toggle
                    id="rp-cover"
                    size="sm"
                    labelText="In colour across the page"
                    labelA="Off"
                    labelB="On"
                    toggled={block.cover}
                    onToggle={(cover) => change({ cover })}
                  />
                  {block.cover && (
                    <Toggle
                      id="rp-whole"
                      size="sm"
                      labelText="Fill the page"
                      labelA="Off"
                      labelB="On"
                      toggled={block.size === 'page'}
                      onToggle={(on) => change({ size: on ? 'page' : 'normal' })}
                    />
                  )}
                </>
              )}
              {block.type === 'summary' && (
                <p className="st-quiet">Written from the numbers of the period, in the language of the report.</p>
              )}
              {block.type === 'chart' && (
                <>
                  <Pick
                    id="rp-picture"
                    label="Show"
                    items={PICTURES.filter((item) => seesVisitors || item.group !== 'Visitors').map((item) => ({
                      id: item.id,
                      label: `${item.group}: ${item.label}`,
                    }))}
                    value={block.picture}
                    onChange={(id) =>
                      change({ picture: id, asTable: block.asTable && !pictureOfId(id)?.plain, text: '' })
                    }
                  />
                  <TextInput
                    id="rp-title"
                    labelText="Title"
                    placeholder="Automatic"
                    value={block.text}
                    onChange={(event) => change({ text: event.target.value }, 'text')}
                  />
                  {!pictureOfId(block.picture)?.plain && (
                    <Toggle
                      id="rp-table"
                      size="sm"
                      labelText="As a table"
                      labelA="Off"
                      labelB="On"
                      toggled={block.asTable}
                      onToggle={(asTable) => change({ asTable })}
                    />
                  )}
                </>
              )}
              {block.type === 'figures' && (
                <CheckboxGroup legendText="Figures">
                  {measures.map((item) => (
                    <Checkbox
                      key={item.id}
                      id={`rp-m-${item.id}`}
                      labelText={item.label}
                      checked={block.measures.includes(item.id)}
                      onChange={(_event, { checked }) =>
                        change({
                          measures: MEASURES.map((entry) => entry.id).filter((id) =>
                            id === item.id ? checked : block.measures.includes(id),
                          ),
                        })
                      }
                    />
                  ))}
                </CheckboxGroup>
              )}
              {['chart', 'figures', 'summary'].includes(block.type) && (
                <Toggle
                  id="rp-compare"
                  size="sm"
                  labelText="Compare"
                  labelA="Off"
                  labelB="On"
                  toggled={block.compare}
                  onToggle={(compare) => change({ compare })}
                />
              )}
              {block.type === 'chart' && !block.asTable && (
                <Pick
                  id="rp-size"
                  label="Height"
                  items={SIZES}
                  value={block.size}
                  onChange={(id) => change({ size: id as Block['size'] })}
                />
              )}
              {block.type === 'chart' && (block.asTable || pictureOfId(block.picture)?.rows) && (
                <Pick
                  id="rp-limit"
                  label="At most"
                  items={[3, 4, 5, 6, 8, 10, 20].map((value) => ({
                    id: String(value),
                    label: value === 20 ? 'All, up to 20' : `${value} rows`,
                  }))}
                  value={String(block.limit)}
                  onChange={(id) => change({ limit: Number(id) })}
                />
              )}
              {!['break', 'divider', 'title'].includes(block.type) && (
                <Pick
                  id="rp-width"
                  label="Width"
                  items={WIDTHS}
                  value={block.width}
                  onChange={(id) => change({ width: id as Block['width'] })}
                />
              )}
              {block.type === 'break' && (
                <p className="st-quiet">
                  What follows starts on a new page. Without it, blocks run on when a page is full.
                </p>
              )}
              {tooTall.includes(block.id) && (
                <p className="st-quiet">This block is taller than the page. Choose fewer rows or a lower height.</p>
              )}
            </div>
          )}
        </aside>
      </div>
      <AddDialog open={adding} lang={doc.lang} stats={numbers} onClose={() => setAdding(false)} onAdd={add} />
      {createPortal(
        <Modal
          open={dialog !== null}
          size="xs"
          danger={dialog?.kind === 'delete'}
          modalHeading={
            dialog?.kind === 'delete'
              ? `Delete “${template.name}”?`
              : dialog?.kind === 'rename'
                ? 'Rename template'
                : 'Save as a new template'
          }
          primaryButtonText={dialog?.kind === 'delete' ? 'Delete' : 'Save'}
          secondaryButtonText="Cancel"
          primaryButtonDisabled={!dialog?.name.trim() || write.isPending}
          onRequestClose={() => setDialog(null)}
          onRequestSubmit={confirm}
        >
          {dialog?.kind === 'delete' ? (
            <p>
              {template.kind === 'local'
                ? 'It was never saved, so it is gone for good.'
                : 'Everybody who uses this template loses it.'}
            </p>
          ) : (
            <TextInput
              id="rp-name"
              labelText="Name"
              maxLength={80}
              value={dialog?.name ?? ''}
              onChange={(event) => setDialog((old) => old && { ...old, name: event.target.value })}
            />
          )}
        </Modal>,
        document.body,
      )}
    </div>
  );
}
