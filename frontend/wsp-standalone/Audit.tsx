import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';

type Row = { what: string; today: string; known: string; next: string; to: string };
const DOUBLE: Row[] = [
  { what: 'Farbnamen', today: '81 Artikel haben einen von Hand getippten deutschen Farbnamen, „Schwarz“ steht 9 Mal da.', known: 'Im Inventar sind es nur 46 verschiedene Farben.', next: 'Jede Farbe einmal übersetzen. Neue Artikel übernehmen den Namen.', to: '/website/material' },
  { what: 'Geräte', today: '15 Einträge von Hand angelegt, danach jeweils die Maschine dazu ausgewählt.', known: '12 davon stehen schon unter Machines (13 Maschinen).', next: 'Die Liste kommt aus Machines. Nur Arbeitsplätze legst du selbst an.', to: '/website/devices' },
  { what: 'Material am Gerät', today: 'Einmal als Text („PLA, PETG, ABS, ASA …“) und einmal als Gruppe zum Auswählen. ASA steht im Text, ist aber nicht im Inventar.', known: 'Das Inventar weiß, welches Material zu welchem Prozess gehört.', next: 'Bei Druckern, Vinylcutter, UV und Sublimation automatisch, was da ist.', to: '/website/devices/bambu-lab-h2d' },
  { what: 'So geht es', today: 'Dieselben zwei Schritte stehen bei allen drei 3D-Druckern, auf Deutsch und Englisch.', known: 'Alle drei hängen am selben Prozess.', next: 'Einmal schreiben, gilt für alle Geräte des Prozesses.', to: '/website/devices/prusa-core-one' },
  { what: 'Geschlossen', today: 'Hinweis von Hand anlegen, mit Farbe, Bild, Beginn und Ende.', known: 'Die Pausen stehen bei den Open Days, und die Website zeigt sie schon selbst an.', next: 'Pausen erscheinen in den News von selbst und lassen sich ausblenden. Der Name dort ist noch „ChristmasBreak“.', to: '/website/news' },
  { what: 'Hinweise', today: 'Einmal für die Website, einmal unter Signage für die Bildschirme.', known: 'Beides ist derselbe Text mit einem Zeitraum.', next: 'Ein Hinweis, mit Häkchen auch für die Bildschirme.', to: '/website/news' },
  { what: 'Preis', today: '„0,5 Cent pro Stich“ steht als Text bei der Stickmaschine.', known: 'Preise werden unter Pricing gepflegt.', next: 'Text entfernen. Ob die Website Preise zeigen soll, entscheidest du.', to: '/website/devices/brother-pr1055x' },
  { what: 'Bereiche', today: 'Der Bereich wird bei jedem Gerät neu getippt, zweisprachig.', known: 'Es sind nur 5 Bereiche.', next: 'Aus einer Liste wählen.', to: '/settings/website' },
];
const PLACES = [
  ['News', 'Beiträge und Hinweise in einer Liste. Beiträge schreibst du direkt auf der Seite, wie sie aussehen wird.', '/website/news'],
  ['Devices', 'Alle Maschinen mit ihren Schaltern auf einen Blick. Dieselbe Seite gibt es auch direkt bei der Maschine.', '/website/devices'],
  ['Material', 'Was das Inventar hat, sortiert nach Gerät. Ein Klick blendet eine Farbe aus.', '/website/material'],
  ['Settings', 'Was man einmal einstellt: Adresse, Schlüssel, Kontakt, Bereiche, Kompetenzen.', '/settings/website'],
] as const;

export function AuditPage() {
  return (
    <PageShell title="Website neu" width="wide" breadcrumbs={[{ label: 'Entwurf' }]}>
      <div className="wx-audit" lang="de">
        <section className="wx-panel wx-lead">
          <p>Wirklich neu schreiben muss man nur <strong>Beiträge, Hinweise, Beschreibungen und Fotos</strong>. Fast alles andere weiß Core schon. Aus sechs Seiten werden drei, dazu eine in den Settings.</p>
        </section>
        <div className="wx-places">
          {PLACES.map(([name, body, to]) => (
            <Link key={name} to={to}><h2>{name}</h2><p>{body}</p><ArrowRight size={20} /></Link>
          ))}
        </div>
        <section className="wx-panel">
          <header className="wx-panel__head"><h2>Was man heute doppelt anlegt</h2></header>
          <div className="wx-double">
            <div className="wx-double__head" aria-hidden="true"><span /><span>Heute</span><span>Core weiß schon</span><span>Vorschlag</span></div>
            {DOUBLE.map((row) => (
              <article key={row.what}>
                <h3>{row.what}</h3>
                <p data-label="Heute">{row.today}</p>
                <p data-label="Core weiß schon">{row.known}</p>
                <div data-label="Vorschlag"><p>{row.next}</p><Button as={Link} to={row.to} kind="ghost" size="sm" renderIcon={ArrowRight}>Ansehen</Button></div>
              </article>
            ))}
          </div>
        </section>
        <div className="wx-cols">
          <section className="wx-panel">
            <header className="wx-panel__head"><h2>Fällt weg</h2></header>
            <ul>
              <li>Die Seite „Images &amp; colours“. Bilder lädst du dort hoch, wo du sie brauchst.</li>
              <li>Die Seiten „Notices“ und „Connection“. Hinweise stehen bei den News, die Verbindung in den Settings.</li>
              <li>Positionsnummern. Sortiert wird mit Pfeilen in der Liste.</li>
              <li>Jedes Feld doppelt für Deutsch und Englisch. Oben schaltest du die Sprache um, leere englische Felder zeigen den deutschen Text.</li>
              <li>Getrennte Bilder für Cover und Banner bei Beiträgen. Ein Bild reicht für beides.</li>
            </ul>
          </section>
          <section className="wx-panel">
            <header className="wx-panel__head"><h2>Was dafür noch fehlt</h2></header>
            <ul>
              <li>Drehbank und Fräse hängen beide am Prozess „MechanicalStuff“. Den müsste man trennen, damit Core weiß, welches Gerät zu „Lathe“ und „Milling“ gehört. Heute errät die Website das am Namen.</li>
              <li>Fahrradteile gehören zu keinem Prozess und bleiben deshalb ein eigener Abschnitt.</li>
              <li>Kontakt, Ort und Materialtipps wie „Biegsam wie Gummi“ stehen heute fest im Code der Website. Im Entwurf sind sie in Core änderbar.</li>
              <li>Fotos: Auf Staging ist noch kein einziges Bild hochgeladen.</li>
            </ul>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
