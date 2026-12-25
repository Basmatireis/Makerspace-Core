import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { StackCard } from '../src/app/components/CardList';

const ROWS = [
  ['Aufbau', 'Jeder Reiter ist anders gebaut, und man scrollt durch viele Diagramme.', 'Alle Reiter sind gleich gebaut: oben Kennzahlen, darunter ein Bild zur gewählten Zahl, rechts die Details. Am Computer passt alles auf einen Schirm.', 'overview'],
  ['Einstieg', 'Sechs Kacheln und drei Diagramme. Was davon wichtig ist, musst du selbst herausfinden.', '„Stands out“ steht rechts neben dem Diagramm und nennt, was gerade ungewöhnlich ist. Ein Klick führt zur Ursache.', 'overview'],
  ['Zeitraum und Filter', 'Nur der Zeitraum, als eigene Zeile.', 'Ein Knopf im Seitenkopf mit Semestern, Vergleich und eigenen Daten, daneben das Filtermenü der App. Beides gilt auf allen Reitern.', 'overview'],
  ['Hinter die Zahl schauen', 'Geht nicht. Die Diagramme lassen sich nicht anklicken.', 'Jede Woche, jede Maschine und jeder Fehlergrund lässt sich öffnen, bis zu den einzelnen Jobs.', 'machines'],
  ['Besuche und Open Days', 'Kommen in der Statistik nicht vor.', 'Welche Stunden voll sind, wie viele Besucher auf jede Person im Dienst kommen und welcher Wochentag sich lohnt.', 'visits'],
  ['Geld und Material', 'Diagramme zu Preisgruppen, Material in einem eigenen Reiter.', 'Vom berechneten Preis bis zu dem, was übrig bleibt. Dazu offene Beträge und wie lange das Material noch reicht.', 'money'],
  ['Eigene Fragen', '„Explore“ kann 14 feste Kombinationen.', 'Elf Werte, acht Aufteilungen, über Zeit, Wochentag oder Uhrzeit. Speichern, teilen oder in einen Bericht übernehmen.', 'explore'],
  ['Bericht', 'Gibt es nicht.', 'Ein eigener Reiter mit Baukasten wie bei den PDF-Vorlagen, eigenen Vorlagen und Formaten von A4 bis 16:9. Herunterladen als PDF, PNG oder CSV.', 'report'],
  ['Daten mitnehmen', 'Geht nicht.', 'Jedes Bild lässt sich als Tabelle zeigen und als CSV herunterladen.', 'machines'],
] as const;
export function Concept() {
  return (
    <PageShell title="Statistik neu, zweite Runde" width="wide" breadcrumbs={[{ label: 'Entwurf' }]}>
      <div className="st-stack" lang="de">
        <StackCard title="Was sich ändert">
          <div className="st-compare"><div aria-hidden="true"><span /><span>Heute</span><span>Vorschlag</span></div>
            {ROWS.map(([name, today, next, tab]) => <article key={name}><h3>{name}</h3><p data-label="Heute">{today}</p><p data-label="Vorschlag">{next}</p><Button as={Link} to={`/statistics?tab=${tab}`} kind="ghost" size="sm" renderIcon={ArrowRight}>Ansehen</Button></article>)}
          </div>
        </StackCard>
        <div className="st-two">
          <StackCard title="Was Core dafür neu speichern muss">
            <ul className="st-bullets">
              <li>Wie viele Leute pro Stunde da sind. Heute bleibt nach dem Auschecken nur eine Summe pro Tag. Die Stundenansicht füllt sich also erst ab dem Update.</li>
              <li>Einen Fehlergrund pro Job. Bei den Bambu-Druckern kommen viele Fehler schon vom Drucker, sonst wählt man den Grund beim Abschließen.</li>
              <li>Gespeicherte Ansichten und Berichtsvorlagen. Das PDF macht dann der Server wie bei den anderen PDFs, mit auswählbarem Text statt Bildern wie hier im Entwurf.</li>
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
