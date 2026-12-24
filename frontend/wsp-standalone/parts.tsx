import { useRef, type ReactNode } from 'react';
import { Button, ContentSwitcher, Link as CarbonLink, Switch } from '@carbon/react';
import { ArrowRight, Image, TrashCan } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import type { Lang, Text } from './model';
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
