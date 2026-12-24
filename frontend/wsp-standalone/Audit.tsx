import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';

type Row = { what: string; today: string; known: string; next: string; to: string };
const DOUBLE: Row[] = [
  { what: 'Geräte', today: '15 Einträge mit Text, Bereich und Reihenfolge, danach jeweils die Maschine dazu ausgewählt.', known: 'Platz im Raum und 3D-Modell stehen fest in der Website. Ein neues Gerät braucht dort ohnehin Arbeit.', next: 'Texte, Fotos und Reihenfolge wandern in die Website. Core liefert nur, ob eine Maschine frei ist.', to: '/workshop/machines/Bambulab%20X1C%2002' },
  { what: 'Material', today: 'Eigene Seite, auf der man dieselben Arten und Artikel noch einmal in Gruppen legt.', known: 'Das Inventar hat Arten, Varianten, Farben und Bestand.', next: 'Ein Häkchen und der deutsche Name direkt bei der Kategorie im Inventar.', to: '/workshop/inventory' },
  { what: 'Farbnamen', today: '81 Artikel haben einen von Hand getippten deutschen Farbnamen, „Schwarz“ steht 9 Mal da.', known: 'Im Inventar sind es nur 46 verschiedene Farben.', next: 'Einmal beim Artikel übersetzen, gilt für alle in dieser Farbe.', to: '/workshop/inventory' },
  { what: 'Ferien', today: 'Hinweis von Hand anlegen, mit Farbe, Bild, Beginn und Ende.', known: 'Die Ferien stehen bei den Open Days.', next: 'Ein Schalter für alle Ferien. Der Banner kommt eine Woche vorher und verschwindet von selbst.', to: '/website/news' },
  { what: 'Events', today: 'Für einen Banner legt man das Event noch einmal als Hinweis an.', known: 'Titel, Termin und öffentliche Seite stehen beim Event.', next: 'Ein Schalter für alle Events mit öffentlicher Seite. Der Banner führt zum Event.', to: '/website/news' },
  { what: 'Hinweise', today: 'Einmal für die Website, einmal unter Signage für die Bildschirme.', known: 'Beides ist derselbe Text mit einem Zeitraum.', next: 'Ein Hinweis, mit Häkchen auch für die Bildschirme.', to: '/website/news' },
];
const PLACES = [
  ['Website', 'Beiträge und Hinweise in einer Liste. Beiträge schreibst du direkt auf der Seite, wie sie aussehen wird.', '/website/news'],
  ['Inventory', 'Bei der Kategorie: auf der Website zeigen und der deutsche Name.', '/workshop/inventory'],
  ['Machines', 'Bei der Maschine: an welchem Gerät der Website ihr Zustand steht. Einmal auswählen.', '/workshop/machines/Bambulab%20X1C%2002'],
  ['Settings', 'Adresse und Schlüssel der Website.', '/settings/website'],
] as const;

export function AuditPage() {
  return (
    <PageShell title="Website neu" width="wide" breadcrumbs={[{ label: 'Entwurf' }]}>
      <div className="wx-audit" lang="de">
        <section className="wx-panel wx-lead">
          <p>Für die Website schreiben muss man in Core nur <strong>Beiträge und Hinweise</strong>. Aus sechs Seiten wird eine. Der Rest steht dort, wo man ihn ohnehin pflegt.</p>
        </section>
        <div className="wx-places">
          {PLACES.map(([name, body, to]) => (
            <Link key={name} to={to}><h2>{name}</h2><p>{body}</p><ArrowRight size={20} /></Link>
          ))}
        </div>
        <section className="wx-panel">
          <header className="wx-panel__head"><h2>Was man heute doppelt anlegt</h2></header>
          <div className="wx-double">
            <div className="wx-double__head" aria-hidden="true"><span /><span>Heute</span><span>Gibt es schon</span><span>Vorschlag</span></div>
            {DOUBLE.map((row) => (
              <article key={row.what}>
                <h3>{row.what}</h3>
                <p data-label="Heute">{row.today}</p>
                <p data-label="Gibt es schon">{row.known}</p>
                <div data-label="Vorschlag"><p>{row.next}</p><Button as={Link} to={row.to} kind="ghost" size="sm" renderIcon={ArrowRight}>Ansehen</Button></div>
              </article>
            ))}
          </div>
        </section>
        <div className="wx-cols">
          <section className="wx-panel">
            <header className="wx-panel__head"><h2>Fällt weg</h2></header>
            <ul>
              <li>Die Seite „Devices“. Beschreibungen, Fotos, Bereiche und „auf der Startseite“ gehören zur Website.</li>
              <li>Die Seite „Material“ mit ihren Gruppen. Sie wiederholt das Inventar.</li>
              <li>Die Seite „Images &amp; colours“. Bilder lädst du dort hoch, wo du sie brauchst.</li>
              <li>Die Seiten „Notices“ und „Connection“. Hinweise stehen bei den Beiträgen, die Verbindung in den Settings.</li>
              <li>Jedes Feld doppelt für Deutsch und Englisch. Oben schaltest du die Sprache um, leere englische Felder zeigen den deutschen Text.</li>
              <li>Getrennte Bilder für Cover und Banner bei Beiträgen. Ein Bild reicht für beides.</li>
            </ul>
          </section>
          <section className="wx-panel">
            <header className="wx-panel__head"><h2>Was das bedeutet</h2></header>
            <ul>
              <li>Einen Gerätetext ändert man im Code der Website. Er ist erst nach deren nächstem Update online.</li>
              <li>Die 15 Texte von Staging ziehen einmal in die Website um.</li>
              <li>Einzelne Artikel lassen sich nicht mehr verstecken, nur ganze Kategorien.</li>
              <li>Welche Filamente zu welchem Drucker gehören, weiß das Inventar über den Prozess. ASA steht heute im Text, ist aber nicht im Inventar.</li>
            </ul>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
