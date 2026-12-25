import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';
import { StackCard as Card } from '../src/app/components/CardList';

const M = '/workshop/machines';
const PLACES = [
  ['Machines', 'Eine Tabelle nach Arbeitsgruppen. Jede Maschine hat ihren festen Platz, die Details stehen immer daneben.', M],
  ['Eine Maschine', 'Oben, was sie gerade macht. Darunter das Filament und was zu tun ist.', `${M}/x1c-01`],
  ['Wartung', 'Pläne nach Fälligkeit, gezählt in Tagen, Stunden oder Läufen. Schritte und Verlauf stehen daneben.', `${M}?tab=maintenance`],
  ['To-dos', 'Bald fällige Wartung taucht hier von selbst auf und wird hier oder bei der Maschine erledigt.', '/working-groups/tasks'],
] as const;
const ROWS = [
  ['Zustand setzen', 'Geht an vier Stellen: Dashboard (zweimal), Arbeitsgruppe und Maschinenseite.', 'Nur in Workshop, mit „Change status“ neben der Liste oder auf der Seite der Maschine. Dashboard und Arbeitsgruppe zeigen ihn und führen hin. Mitglieder der Gruppe dürfen ihn weiter setzen.', `${M}?machine=x1c-02`],
  ['Zustand sehen', 'Die Maschinenliste zeigt „Out of order“ als „Maintenance“ und „Limited“ gar nicht. Auf der Seite stehen zwei Zustände nebeneinander.', 'Ein Wort pro Maschine, überall dasselbe. Der Grund steht daneben.', M],
  ['Problem melden', 'Im Ticket gibt es „It cannot be used right now“. Die Maschine bleibt trotzdem frei, auch am Kiosk.', 'Eine Meldung macht beides: Die Gruppe bekommt das Problem, und die Maschine ist sofort gesperrt oder eingeschränkt.', `${M}/x1c-01`],
  ['Wartung', 'Wiederkehrende To-dos in der Arbeitsgruppe, ohne Schritte und ohne Verlauf pro Maschine. Auf der Maschinenseite sieht man nichts davon.', 'Pläne gehören zur Maschine. Beim Erledigen hakst du Schritte ab, die Maschine ist währenddessen gesperrt, und der Verlauf bleibt.', `${M}/laser?tab=maintenance`],
  ['Maschinenseite', 'Der Zustand steht dreimal da, Prozess und Erfassung zweimal. Dazu sechs Kacheln mit Zahlen, die Fehlerrate über alle Zeiten.', 'Der Zustand steht einmal ganz oben. Darunter Filament, dann Probleme und fällige Wartung in einer Liste. Die Läufe stehen im Reiter „Runs“, in derselben Tabelle wie unter Jobs.', `${M}/x1c-01`],
  ['Einrichten', 'Verteilt auf „Edit machine“, „Printer setup“ und die Einstellungen der Arbeitsgruppe.', 'Ein Reiter „Settings“ bei der Maschine, auch mit zuständiger Gruppe und Website-Gerät.', `${M}/x1c-01?tab=settings`],
  ['Hängende Drucke', 'Auf Staging druckt der H2D laut App seit 568 Stunden, weil der Connector offline ist.', 'Die Liste zeigt „Still running?“, sobald ein Druck längst fertig sein müsste. Ein Klick beendet ihn.', `${M}?machine=h2d`],
] as const;
const NEW = [
  ['Schild mit QR-Code', 'Klebt an der Maschine und öffnet am Handy ihre normale Seite: oben der Zustand, darunter offene Probleme und „Report a problem“.', `${M}/x1c-01?tab=settings`],
  ['Wartung und Verlauf', 'Oben die letzten 90 Tage, darunter die geplante Wartung und alles, was mit der Maschine schon war.', `${M}/x1c-01?tab=maintenance`],
  ['Filament mit Abgleich', 'Pro Slot: was der Drucker liest, welche Spule eingetragen ist und eine Warnung, wenn beides nicht passt. Beim Wechseln stehen passende Spulen oben.', `${M}/x1c-01`],
  ['Gleicher Plan für mehrere', 'Ein Wartungsplan lässt sich beim Anlegen auf baugleiche Maschinen übernehmen.', `${M}?tab=maintenance`],
] as const;

const See = ({ to }: { to: string }) => <Button as={Link} to={to} kind="ghost" size="sm" renderIcon={ArrowRight}>Ansehen</Button>;
export function AuditPage() {
  return (
    <PageShell title="Maschinen neu" width="wide" breadcrumbs={[{ label: 'Entwurf' }]}>
      <div className="mc-audit" lang="de">
        <div className="mc-places">{PLACES.map(([name, body, to]) => <Link key={name} to={to}><h2>{name}</h2><p>{body}</p><ArrowRight size={20} /></Link>)}</div>
        <Card title="Was heute umständlich ist">
          <div className="mc-compare">
            <div className="mc-compare__head" aria-hidden="true"><span /><span>Heute</span><span>Vorschlag</span></div>
            {ROWS.map(([what, today, next, to]) => <article key={what}><h3>{what}</h3><p data-label="Heute">{today}</p><div data-label="Vorschlag"><p>{next}</p><See to={to} /></div></article>)}
          </div>
        </Card>
        <Card title="Neue Funktionen im Entwurf">
          <div className="mc-new">{NEW.map(([name, body, to]) => <article key={name}><h3>{name}</h3><p>{body}</p><See to={to} /></article>)}</div>
        </Card>
        <div className="mc-half">
          <Card title="Fällt weg">
            <ul className="mc-bullets">
              <li>Der Reiter „Printers“. Er enthält keine Drucker, nur den Katalog der Fehlercodes. Der zieht mit den Prozessen in die Settings.</li>
              <li>„All machines and places“ auf dem Dashboard. Dort steht nur noch, was nicht geht.</li>
              <li>Die Spalten „Failure rate“ und „Connector“ in der Liste. Meldet sich ein Drucker nicht mehr, steht das bei der Maschine.</li>
              <li>Maschinen und Orte in den Einstellungen der Arbeitsgruppen. Die Gruppe wählt man bei der Maschine.</li>
            </ul>
          </Card>
          <Card title="Was sich dadurch ändert">
            <ul className="mc-bullets">
              <li>Wer melden darf, kann eine Maschine damit auch sperren. Heute dürfen das nur die Gruppe und das Management. Freigeben dürfen weiter nur sie.</li>
              <li>Maschinen ohne Gruppe können Probleme bekommen, sie gehen ans Management. Heute braucht ein Ticket eine Gruppe.</li>
              <li>Deine bisherigen Wartungs-To-dos werden zu Plänen, mit Intervall, Zählerstand und Kommentaren.</li>
              <li>Zuständige Gruppe und Orte legt das Management fest. Heute können das auch Leads für ihre eigene Gruppe.</li>
              <li>Tickets und normale To-dos bleiben in den Arbeitsgruppen. Ein Problem an einer Maschine ist so ein Ticket, die Maschine zeigt es nur mit an.</li>
            </ul>
          </Card>
        </div>
        <Card title="Ideen für später, nicht im Entwurf">
          <ul className="mc-bullets mc-bullets--two">
            <li>Hilfe an der Maschine: wer eingeschult und gerade da ist, ein kurzer Hinweis und Anleitungen.</li>
            <li>Kamerabild auf der Maschinenseite. Heute gibt es das nur für die Bildschirme.</li>
            <li>Eine Maschine für einen Workshop reservieren, direkt aus dem Event. Dann lohnt sich auch eine Nachricht, sobald eine Maschine frei ist.</li>
            <li>Ersatzteile beim Erledigen einer Wartung aus dem Bestand abbuchen und bei „None left“ einen Einkauf anlegen.</li>
            <li>Nach drei Fehldrucken hintereinander fragen, ob etwas nicht stimmt.</li>
          </ul>
        </Card>
      </div>
    </PageShell>
  );
}
