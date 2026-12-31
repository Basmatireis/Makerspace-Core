import { useCallback, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Heading } from '@carbon/react';
import { Link } from 'react-router-dom';
import { usePageTitle } from '../features/branding/branding';
import { useMediaQuery } from './components/useMediaQuery';
import { PageHeaderSlot } from './pageHeaderSlot';

/** A page above this one. */
export type PageCrumb = {
  label: string;
  to: string;
};

export type PageHeaderProps = {
  title: string;
  titleAdornment?: ReactNode;
  /** Shown before the title, such as a person's picture. */
  media?: ReactNode;
  /** Facts beside the title; they give way when there is no room. */
  meta?: ReactNode;
  /**
   * The pages above this one, without the page itself. Pages that are an entry of the side navigation have none: the
   * navigation already says where they are.
   */
  breadcrumbs?: PageCrumb[];
  actions?: ReactNode;
  tabs?: ReactNode;
};

/** On a phone the application header has no room for a title. */
const PHONE_QUERY = '(max-width: 41.98rem)';
/** The header names at most this many pages above the page. */
const MAX_CRUMBS = 2;
/** Longest title in pixels that is given its full width before the tabs move to their own row (26rem in the styles). */
const TITLE_LIMIT = 416;
/** Room for the gaps between title, tabs and actions. */
const GAPS = 96;

const widthOf = (element: Element) =>
  element.tagName === 'H1' ? Math.min(element.scrollWidth, TITLE_LIMIT) : element.scrollWidth;
const widthOfAll = (elements: Iterable<Element>) =>
  [...elements].reduce((sum, element) => sum + widthOf(element) + 8, 0);

/**
 * Title, sections and actions of a page. They sit in the application header, so the content starts at the top of the
 * page. Tabs that do not fit beside the title get a slim row of their own, which stays below the application header.
 */
export function PageHeader({ title, titleAdornment, media, meta, breadcrumbs = [], actions, tabs }: PageHeaderProps) {
  usePageTitle(title);
  const titleId = useId();
  const slot = useContext(PageHeaderSlot);
  const phone = useMediaQuery(PHONE_QUERY);
  const bar = useRef<HTMLDivElement>(null);
  const tabsBox = useRef<HTMLDivElement>(null);
  const sticky = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  const inHeader = slot !== null && !phone;
  const hasTabs = Boolean(tabs);
  const tabsInRow = hasTabs && stacked;

  const measure = useCallback(() => {
    const row = bar.current;
    // Nothing to measure while the header is not laid out.
    if (!row?.clientWidth) return;
    const tabElements = tabsBox.current?.querySelectorAll('[role="tab"], .page-placeholder__tabs > span') ?? [];
    const needed =
      widthOfAll(row.querySelector('.page-header__title')?.children ?? []) +
      widthOfAll(row.querySelector('.page-header__actions')?.children ?? []) +
      widthOfAll(tabElements);
    setStacked(tabElements.length > 0 && needed + GAPS > row.clientWidth);
    // Sticky table heads and side panels stop below whatever stands still at the top (`--app-top`).
    document.documentElement.style.setProperty('--page-header-height', `${sticky.current?.offsetHeight ?? 0}px`);
  }, []);

  // Titles, tab counts and actions change with the data, so every render measures again; the state only changes when
  // the tabs have to move.
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    if (bar.current) observer.observe(bar.current);
    if (sticky.current) observer.observe(sticky.current);
    return () => observer.disconnect();
  }, [measure, slot, inHeader, tabsInRow]);
  useLayoutEffect(() => {
    // The first measurement may have used the fallback font.
    void document.fonts?.ready.then(measure);
    return () => {
      document.documentElement.style.removeProperty('--page-header-height');
    };
  }, [measure]);

  const crumbs = breadcrumbs.slice(-MAX_CRUMBS);
  const tabRow = hasTabs && (
    <div ref={tabsBox} className="page-header__tabs">
      {tabs}
    </div>
  );
  const main = (
    <div ref={bar} className="page-header__bar">
      <div className="page-header__title">
        {crumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="page-header__path">
            <ol>
              {crumbs.map((crumb) => (
                <li key={`${crumb.label}-${crumb.to}`}>
                  <Link to={crumb.to}>{crumb.label}</Link>
                </li>
              ))}
            </ol>
          </nav>
        )}
        {media && <span className="page-header__media">{media}</span>}
        <Heading id={titleId} title={title}>
          {title}
        </Heading>
        {titleAdornment}
        {meta && <div className="page-header__meta">{meta}</div>}
      </div>
      {!tabsInRow && tabRow}
      {actions && <div className="page-header__actions">{actions}</div>}
    </div>
  );

  if (inHeader)
    return (
      <>
        {createPortal(
          <div className="page-header" role="group" aria-labelledby={titleId}>
            {main}
          </div>,
          slot,
        )}
        {tabsInRow && (
          <div ref={sticky} className="page-header-row">
            {tabRow}
          </div>
        )}
      </>
    );
  return (
    <header ref={sticky} className="page-header page-header-row" aria-labelledby={titleId}>
      {main}
      {tabsInRow && tabRow}
    </header>
  );
}
