import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { ARTICLES, MANY, MANY_KEY, MATERIALS } from './data';
import { StackCard } from '../src/app/components/CardList';

const ROWS = [
  ['Aufbau', 'Jeder Reiter ist anders gebaut, und man scrollt durch viele Diagramme.', 'Ein Reiter pro Thema, darin Gruppen mit Seiten. Alle sind gleich gebaut: oben die Kennzahlen, darunter ein Bild, das zur Frage passt, rechts die Details. Jedes Bild lässt sich als PNG oder CSV speichern. Auffälliges steht direkt bei der Seite, die es betrifft.', 'visitors'],
  ['Besuche', 'Kommen in der Statistik nicht vor.', 'Besuche pro Woche, für jeden einzelnen Open Day, nach Wochentag und nach Uhrzeit. Dazu Besucher pro Person im Dienst und wie viele Eingeschulte die Geräte wirklich nutzen.', 'visitors'],
  ['Wann welches Gerät läuft', 'Nur Stunden pro Maschine als Summe.', 'Eine Zeitleiste mit allen Läufen und den Open Days dahinter, für eine Woche oder einen Tag. Dazu, wie viel der Laufzeit auf Open Days fällt und auf welche.', 'machines'],
  ['Jobs', 'Anzahl und Erfolg im Überblick.', 'Durchschnittliche Länge, Durchschnittspreis und Fehlerquote pro Maschine, jeweils mit jedem einzelnen Job als Punkt und mit Vergleich. Von jeder Zahl geht es direkt auf die Jobs-Seite mit den passenden Filtern.', 'jobs'],
  ['Einnahmen und Ausgaben', 'Nur was Jobs gekostet haben, nach Preisgruppe.', 'Einnahmen gegen Einkäufe über die Zeit. Was jeder Artikel, jede Variante, jede Maschine und jede Preisgruppe eingebracht hat, auch pro Maschinenstunde.', 'money'],
  ['Material', 'Verbrauch als Diagramm.', 'Was verbraucht wurde, was in Fehldrucken verloren ging, wie lange der Bestand noch reicht und was nachzukaufen ist.', 'material'],
  ['Bericht', 'Gibt es nicht.', 'Ein eigener Reiter mit Baukasten wie bei den PDF-Vorlagen. Er nimmt dieselben Grafiken wie die anderen Reiter und schreibt eine Zusammenfassung dazu. Mit eigenen Vorlagen und Formaten von A4 bis 16:9. Herunterladen als PDF, PNG oder CSV.', 'report'],
] as const;
export function Concept() {
  return (
    <PageShell title="Was sich ändert" width="wide">
      <div className="st-stack" lang="de">
        <StackCard title="Heute und Vorschlag">
          <div className="st-compare"><div aria-hidden="true"><span /><span>Heute</span><span>Vorschlag</span></div>
            {ROWS.map(([name, today, next, tab]) => <article key={name}><h3>{name}</h3><p data-label="Heute">{today}</p><p data-label="Vorschlag">{next}</p><Button as={Link} to={`/statistics?tab=${tab}`} kind="ghost" size="sm" renderIcon={ArrowRight}>Ansehen</Button></article>)}
          </div>
        </StackCard>
        <div className="st-two">
          <StackCard title="Was Core dafür neu speichern muss">
            <ul className="st-bullets">
              <li>Wie viele Leute pro Stunde da sind. Heute bleibt nach dem Auschecken nur eine Summe pro Tag. Die Stundenansicht füllt sich also erst ab dem Update.</li>
              <li>Auf der Jobs-Seite zwei Filter mehr, für Material und Preisgruppe, und „Not paid“ bei Billing. Dann führt jede Zahl genau zu ihren Jobs.</li>
              <li>Berichtsvorlagen. Das PDF macht dann der Server wie bei den anderen PDFs, mit auswählbarem Text statt Bildern wie hier im Entwurf.</li>
            </ul>
          </StackCard>
          <StackCard title="Entwurf mit viel mehr Artikeln">
            <p>{MANY ? `Du siehst gerade ${ARTICLES.length} Artikel in ${MATERIALS.length} Materialien.` : 'Zum Ausprobieren, wie alles mit einem viel größeren Inventar aussieht.'}</p>
            <Button kind="tertiary" size="md" onClick={() => { try { localStorage.setItem(MANY_KEY, MANY ? '0' : '1'); } catch { return; } window.location.reload(); }}>{MANY ? 'Zurück zum kleinen Inventar' : 'Mit großem Inventar ansehen'}</Button>
          </StackCard>
          <StackCard title="Was bewusst fehlt">
            <ul className="st-bullets">
              <li>Statistiken über einzelne Personen, auch über das Team. Gezählt werden nur Gruppen.</li>
              <li>Strom, Miete und Arbeitszeit. Ausgaben sind nur, was als Einkauf in Core steht.</li>
              <li>Wie oft jemand wiederkommt. Core speichert absichtlich nicht, wer wann da war.</li>
            </ul>
          </StackCard>
        </div>
      </div>
    </PageShell>
  );
}
