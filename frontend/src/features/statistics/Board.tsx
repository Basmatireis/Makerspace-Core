// Every tab looks the same: a row of figures, one picture of the chosen figure, and beside it the details of what is selected.
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { IconButton } from '@carbon/react';
import { ChartColumn, Checkmark, DataTable, Add, Information, WarningAlt } from '@carbon/icons-react';
// By its own path: an icon from the package's index would land in the first load of the app.
import Csv from '@carbon/icons-react/es/Csv.js';
import { useNotify } from '../../app/toasts';
import { findings } from './compute';
import { csvOf, saveFile, slug } from './files';
import { PngButton } from './PngButton';
import { useStats } from './store';
import { pictureOfId } from './report/model';
import { Here, useMode } from './report/mode';

export type Go = (tab: string, figure?: string, pick?: string) => void;
export type TabProps = { figure?: string; pick?: string; go: Go };
export type FigureItem = { id: string; group: string; label: string; value: string; change?: ReactNode };
/** The pages of a tab. They stand in groups; the number on each is its short answer. */
function Figures({
  items,
  chosen,
  alerts,
  onChoose,
}: {
  items: FigureItem[];
  chosen: string;
  alerts: string[];
  onChoose: (id: string) => void;
}) {
  const groups = [...new Set(items.map((item) => item.group))];
  return (
    <div className="st-groups">
      {groups.map((group) => {
        const own = items.filter((item) => item.group === group);
        return (
          <section key={group} style={{ flexGrow: own.length }}>
            <h2>{group}</h2>
            <div className="st-figures">
              {own.map((item) => (
                <button type="button" key={item.id} aria-pressed={item.id === chosen} onClick={() => onChoose(item.id)}>
                  <span>
                    {item.label}
                    {alerts.includes(item.id) && <WarningAlt size={16} aria-label="Something stands out here" />}
                  </span>
                  <strong>{item.value}</strong>
                  {item.change ?? <span className="st-change">&nbsp;</span>}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export type Data = { head: string[]; rows: (string | number)[][] };
/** The picture: its data as a table, and as a file. */
export function Picture({
  title,
  note,
  hint,
  legend,
  data,
  format = String,
  actions,
  when,
  children,
}: {
  title: string;
  note?: ReactNode;
  /** How to use it; not part of a saved picture. */ hint?: string;
  legend?: ReactNode;
  data?: Data;
  format?: (value: number, column: number) => string;
  actions?: ReactNode;
  /** What the picture says about its time instead of the period. */ when?: string;
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  const section = useRef<HTMLElement>(null);
  const { range, addToReport } = useStats();
  const mode = useMode();
  const here = useContext(Here);
  const collect = mode?.collect;
  const shownTitle = mode ? mode.title || mode.say(title) : title;
  useEffect(() => {
    if (data) collect?.(shownTitle, data);
  });
  const notify = useNotify();
  const download = () =>
    data &&
    saveFile(
      `${when ? slug(`${when} ${title}`) : `${slug(title)}-${range.from}-${range.to}`}.csv`,
      csvOf([data.head, ...data.rows]),
    );
  if (mode) {
    const cell = (value: string | number, column: number) =>
      mode.say(typeof value === 'number' ? (Number.isNaN(value) ? '–' : format(value, column)) : value);
    return (
      <section className="rp-chart">
        <h4>{shownTitle}</h4>
        {!mode.asTable && legend}
        {mode.asTable && data ? (
          <table className="rp-table">
            <thead>
              <tr>
                {data.head.map((name) => (
                  <th key={name}>{mode.say(name)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.slice(0, mode.limit).map((row, index) => (
                <tr key={index}>
                  {row.map((value, column) => (
                    <td key={column}>{cell(value, column)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="rp-chart__body">{children}</div>
        )}
      </section>
    );
  }
  return (
    <section ref={section} className="st-picture" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <div className="st-row">
          {actions}
          {pictureOfId(here) && (
            <IconButton
              kind="ghost"
              size="md"
              align="bottom-end"
              label="Add to report"
              onClick={() => {
                const name = addToReport(here);
                notify({ kind: 'success', title: `Added to the report “${name}”`, subtitle: 'It stands at the end.' });
              }}
            >
              <Add />
            </IconButton>
          )}
          {data && <PngButton of={section} title={title} when={when} />}
          {data && (
            <IconButton kind="ghost" size="md" align="bottom-end" label="Download as CSV" onClick={download}>
              <Csv />
            </IconButton>
          )}
          {data && (
            <IconButton
              kind="ghost"
              size="md"
              align="bottom-end"
              label={asTable ? 'Show as picture' : 'Show as table'}
              onClick={() => setAsTable(!asTable)}
            >
              {asTable ? <ChartColumn /> : <DataTable />}
            </IconButton>
          )}
        </div>
      </header>
      {!asTable && legend}
      <div className="st-picture__body">
        {asTable && data ? (
          <table className="st-plain">
            <thead>
              <tr>
                {data.head.map((name) => (
                  <th key={name}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column}>
                      {typeof cell === 'number' ? (Number.isNaN(cell) ? '–' : format(cell, column)) : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          children
        )}
      </div>
      {note && <p className="st-quiet">{note}</p>}
      {hint && <p className="st-quiet st-hint">{hint}</p>}
    </section>
  );
}

export function Board({
  tab,
  figures,
  chosen = '',
  onChoose,
  onPick,
  top,
  picture,
  panel,
}: {
  tab?: string;
  figures?: FigureItem[];
  chosen?: string;
  onChoose?: (id: string) => void;
  onPick?: (id: string) => void;
  top?: ReactNode;
  picture: ReactNode;
  panel: ReactNode;
}) {
  const { data, range, filter, compare } = useStats();
  const [params, setParams] = useSearchParams();
  const mode = useMode();
  // The figure stands in the address, so that the way back from the Jobs page leads to it.
  const first = figures?.[0]?.id;
  const open = params.get('figure') ?? first;
  useEffect(() => {
    if (!mode && chosen && open !== chosen)
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          if (chosen === first) next.delete('figure');
          else next.set('figure', chosen);
          return next;
        },
        { replace: true },
      );
  }, [mode, chosen, open, first, setParams]);
  // What is unusual is said on the page it belongs to.
  const found = useMemo(
    () => (tab && !mode ? findings(data, range, filter, compare).filter((item) => item.go === tab) : []),
    [tab, mode, data, range, filter, compare],
  );
  const notes = found.filter((item) => item.figure === chosen).slice(0, 2);
  if (mode) return picture;
  return (
    <Here.Provider value={`${tab}/${chosen}`}>
      <div className="st-board">
        {figures ? (
          <Figures
            items={figures}
            chosen={chosen}
            alerts={found.filter((item) => item.tone === 'bad').map((item) => item.figure)}
            onChoose={(id) => onChoose?.(id)}
          />
        ) : (
          top
        )}
        <div className="st-board__main">
          {picture}
          <div className="st-side">
            {notes.length > 0 && (
              <ul className="st-found" aria-label="What stands out">
                {notes.map((item) => {
                  const Icon = item.tone === 'bad' ? WarningAlt : item.tone === 'good' ? Checkmark : Information;
                  return (
                    <li key={item.id}>
                      <button type="button" onClick={() => item.pick && onPick?.(item.pick)}>
                        <Icon size={16} className={`st-tone--${item.tone}`} aria-hidden="true" />
                        <span>
                          <strong>{item.text}</strong>
                          <span>{item.why}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {panel}
          </div>
        </div>
      </div>
    </Here.Provider>
  );
}
