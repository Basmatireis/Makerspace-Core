import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { StackCard } from '../src/app/components/CardList';

const ROWS = [
  ['Einstieg', 'Sechs Kacheln, drei Diagramme und ein paar Höchstwerte. Was davon wichtig ist, musst du selbst herausfinden.', 'Ganz oben stehen Sätze zu dem, was gerade ungewöhnlich ist. Ein Klick führt zur Ursache.', 'overview'],
  ['Hinter die Zahl schauen', 'Geht nicht. Die Diagramme lassen sich nicht anklicken.', 'Jede Woche, jede Maschine und jeder Fehlergrund lässt sich öffnen, bis zu den einzelnen Jobs.', 'overview'],
  ['Vergleichen', 'Nur mit dem Zeitraum davor, nur bei den Kacheln.', 'Mit dem Vorjahr oder dem Zeitraum davor, in Diagrammen und Tabellen. Es gibt Semester statt nur „Last 6 months“, und Ferien sind eingezeichnet.', 'overview'],
  ['Filtern', 'Nur der Zeitraum.', 'Prozess, Maschine, Material und Preisgruppe gelten auf allen Reitern zugleich. Ein Klick auf einen Balken filtert auch.', 'overview'],
  ['Besuche und Open Days', 'Kommen in der Statistik nicht vor.', 'Welche Stunden voll sind, wie viele Besucher auf jede Person im Dienst kommen und welcher Wochentag sich lohnt.', 'visits'],
  ['Maschinen', 'Laufzeit, Auslastung, Fehlerrate und wann etwas läuft.', 'Dazu warum etwas fehlschlägt, wie viele Tage eine Maschine stand und ob ein weiterer Drucker nötig ist.', 'machines'],
  ['Geld und Material', 'Diagramme zu Preisgruppen, Material in einem eigenen Reiter.', 'Vom berechneten Preis bis zu dem, was übrig bleibt. Dazu offene Beträge und wie lange das Material noch reicht.', 'money'],
  ['Eigene Fragen', '„Explore“ kann 14 feste Kombinationen.', 'Elf Werte, acht Aufteilungen, über Zeit, Wochentag oder Uhrzeit. Speichern, teilen, auf die Übersicht legen und in eine Tabelle kopieren.', 'explore'],
  ['Bericht', 'Gibt es nicht.', 'Ein fertiger Bericht für die HTU, auf Deutsch oder Englisch, der sich aus den Zahlen selbst schreibt.', 'report'],
] as const;
export function Concept() {
  return (
    <PageShell title="Statistik neu" width="wide" breadcrumbs={[{ label: 'Entwurf' }]}>
      <div className="st-stack" lang="de">
        <StackCard title="Was sich ändert">
          <div className="st-compare"><div aria-hidden="true"><span /><span>Heute</span><span>Vorschlag</span></div>
            {ROWS.map(([name, today, next, tab]) => <article key={name}><h3>{name}</h3><p data-label="Heute">{today}</p><p data-label="Vorschlag">{next}</p><Button as={Link} to={`/statistics?tab=${tab}`} kind="ghost" size="sm" renderIcon={ArrowRight}>Ansehen</Button></article>)}
          </div>
        </StackCard>
        <div className="st-two st-two--even">
          <StackCard title="Was Core dafür neu speichern muss">
            <ul className="st-bullets">
              <li>Wie viele Leute pro Stunde da sind. Heute bleibt nach dem Auschecken nur eine Summe pro Tag. Die Stundenansicht füllt sich also erst ab dem Update.</li>
              <li>Einen Fehlergrund pro Job. Bei den Bambu-Druckern kommen viele Fehler schon vom Drucker, sonst wählt man den Grund beim Abschließen.</li>
              <li>Gespeicherte Ansichten.</li>
            </ul>
          </StackCard>
          <StackCard title="Was bewusst fehlt">
            <ul className="st-bullets">
              <li>Statistiken über einzelne Personen, auch über das Team. Gezählt werden nur Gruppen.</li>
              <li>Einkäufe und Reparaturen. „Übrig“ heißt hier nur: verrechnet minus Material.</li>
              <li>Wie oft jemand wiederkommt. Core speichert absichtlich nicht, wer wann da war.</li>
            </ul>
          </StackCard>
        </div>
      </div>
    </PageShell>
  );
}
