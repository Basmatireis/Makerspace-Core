import { useRef, type ReactNode } from 'react';
import { Button, ContentSwitcher, Link as CarbonLink, Switch, Tag } from '@carbon/react';
import { ArrowRight, Image, TrashCan } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { articles, type Article, type Device, type Lang, type Text } from './model';
import { useStore } from './store';
import logo from './logo-web.png';

export const say = (value: Text, lang: Lang) => (lang === 'en' && value.en.trim() ? value.en : value.de);

export function LangSwitch({ lang, onChange, missing }: { lang: Lang; onChange: (lang: Lang) => void; missing?: boolean }) {
  return (
    <div className="wx-lang">
      {missing && <span className="wx-quiet">English missing</span>}
      <ContentSwitcher size="sm" aria-label="Language" selectedIndex={lang === 'de' ? 0 : 1} onChange={({ name }) => onChange(name as Lang)}>
        <Switch name="de" text="Deutsch" />
        <Switch name="en" text="English" />
      </ContentSwitcher>
    </div>
  );
}

/** Says where a value comes from and leads there. */
export function Source({ children, to }: { children: ReactNode; to?: string }) {
  return to ? (
    <CarbonLink as={Link} to={to} className="wx-source" renderIcon={ArrowRight}>
      {children}
    </CarbonLink>
  ) : (
    <span className="wx-source wx-quiet">{children}</span>
  );
}

export function Panel({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="wx-panel">
      {(title || action) && (
        <header className="wx-panel__head">
          {title && <h2>{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

/** The photo is dropped or chosen where it is used; there is no page to manage images. */
export function PhotoField({ value, label, onChange }: { value: string | null; label: string; onChange: (url: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const take = (file?: File) => file?.type.startsWith('image/') && onChange(URL.createObjectURL(file));
  return (
    <div className="wx-photo">
      <button
        type="button"
        className="wx-photo__drop"
        onClick={() => input.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          take(event.dataTransfer.files[0]);
        }}
      >
        {value ? <img src={value} alt="" /> : <Image size={24} />}
        <span>{value ? 'Replace' : label}</span>
      </button>
      {value && (
        <Button kind="ghost" size="sm" renderIcon={TrashCan} onClick={() => onChange(null)}>
          Remove
        </Button>
      )}
      <input ref={input} hidden type="file" accept="image/*" aria-label={label} onChange={(event) => take(event.target.files?.[0])} />
    </div>
  );
}

export function useMaterial() {
  const { types, sections, colorNames, hidden } = useStore();
  const label = (article: Article) => article.own ?? colorNames[article.color?.toLowerCase() ?? ''] ?? article.color ?? article.variant ?? article.type;
  const of = (type: string) => articles.filter((article) => article.type === type);
  const visible = (type: string) => of(type).filter((article) => !hidden.includes(article.id));
  const forProcess = (process: string | null) => {
    const section = process ? sections.find((item) => item.process === process) : undefined;
    return section && { section, types: types.filter((type) => type.section === section.id && type.shown) };
  };
  return { label, of, visible, forProcess };
}

export function LiveTag({ device }: { device: Device }) {
  if (device.appointment) return <Tag size="sm" type="gray">Mit Termin</Tag>;
  if (!device.machines.length || !device.live) return <span className="wx-quiet">–</span>;
  return <Tag size="sm" type="green">{device.machines.length > 1 ? `${device.machines.length} von ${device.machines.length} frei` : 'Frei'}</Tag>;
}

/** A page of the website in its own look, inside a browser frame. */
export function SiteFrame({ path, children, bar }: { path: string; children: ReactNode; bar?: ReactNode }) {
  return (
    <figure className="site-frame" aria-label="Preview of the website">
      <div className="site-frame__bar">
        <i /><i /><i />
        <span>makerspace.htugraz.at{path}</span>
        {bar}
      </div>
      <div className="site">
        <div className="site__head" aria-hidden="true">
          <img src={logo} alt="" />
          <b>HTU<br />Makerspace</b>
        </div>
        {children}
      </div>
    </figure>
  );
}
