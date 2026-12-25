/* PROTOTYPE */
import { Button } from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { PageShell } from '../src/app/PageShell';

const ROWS = [
  ['Messages', 'Directory', 'App, an Rollen', 'Titel, Text, Link. Eine Sprache, kein Ende wählbar, bleibt 90 Tage.', 'Wird „Announcements“ mit Ort App'],
  ['Announcements', 'Signage', 'Bildschirme', 'Braucht zuerst eine Vorlage. Zu sehen nur, wenn der Bildschirm ein Feld für Ankündigungen hat.', 'Wird „Announcements“ mit Ort Screens'],
  ['Notices', 'Website', 'Website', 'Deutsch und Englisch, Farbe, Bild, Beginn und Ende.', 'Wird „Announcements“ mit Ort Website'],
  ['Ferien und Events', 'Open Days, Events', 'Website', 'Ferien zeigt die Website schon von selbst. Für einen Event-Banner legt man einen Hinweis an.', 'Kommen von selbst, je Ort ein Häkchen'],
  ['Benachrichtigungs-Regeln', 'Settings', 'App, E-Mail, Bildschirme, Kiosk', 'Automatisch, zum Beispiel „Druck fertig“ oder „Platz frei“.', 'Bleiben, wie sie sind'],
];
export function AuditPage() {
  return (
    <PageShell title="Mitteilungen vereinheitlichen" width="wide" breadcrumbs={[{ label: 'Entwurf' }]}>
      <div className="wx-audit" lang="de">
        <section className="wx-panel wx-lead">
          <p>Eine Ankündigung schreibst du <strong>einmal</strong> und wählst, wo sie erscheint: Website, Bildschirme, Kiosk oder App. Aus drei Seiten wird eine.</p>
          <div><Button as={Link} to="/announcements" renderIcon={ArrowRight}>Entwurf ansehen</Button></div>
        </section>
        <section className="wx-panel">
          <header className="wx-panel__head"><h2>Was es heute gibt</h2></header>
          <div className="wx-double mx-today">
            <div className="wx-double__head" aria-hidden="true"><span /><span>Erscheint auf</span><span>Heute</span><span>Vorschlag</span></div>
            {ROWS.map(([name, menu, where, today, next]) => (
              <article key={name}>
                <h3>{name}<small>{menu}</small></h3>
                <p data-label="Erscheint auf">{where}</p>
                <p data-label="Heute">{today}</p>
                <p data-label="Vorschlag">{next}</p>
              </article>
            ))}
          </div>
        </section>
        <div className="wx-cols">
          <section className="wx-panel">
            <header className="wx-panel__head"><h2>Was besser wird</h2></header>
            <ul>
              <li>„Heute nur bis 18 Uhr“ ist ein Eintrag statt bis zu drei.</li>
              <li>Am Kiosk kannst du zum ersten Mal selbst etwas ankündigen. Heute geht das nur über eine Regel.</li>
              <li>Auf den Bildschirmen erscheint die Ankündigung auch ohne eigenes Feld dafür, als Streifen, Karte oder über den ganzen Bildschirm. Beim Werbescreen also auch.</li>
              <li>In der App wählst du wie bei den Regeln: nur Glocke, Pop-up, Banner oder Dialog.</li>
              <li>Mit einem Enddatum verschwindet alles von selbst, auch in der App.</li>
            </ul>
          </section>
          <section className="wx-panel">
            <header className="wx-panel__head"><h2>Was dafür wegfällt</h2></header>
            <ul>
              <li>Die Vorlagen für Bildschirm-Ankündigungen mit eigenen Feldern und eigenem CSS. Farbe, Bild und Darstellung wählst du direkt bei der Ankündigung.</li>
              <li>Damit auch Bildschirm-Regeln, die nur auf eine bestimmte Vorlage reagieren. Sie reagieren dann auf jede Ankündigung.</li>
            </ul>
          </section>
          <section className="wx-panel">
            <header className="wx-panel__head"><h2>Wenn mehrere gleichzeitig laufen</h2></header>
            <ul>
              <li>Website: immer nur eine. Zuerst „Critical“ und „Warning“, dann andere eigene, dann Ferien, dann Events.</li>
              <li>Bildschirme und Kiosk: alle, die gerade gelten, dringende zuerst.</li>
            </ul>
          </section>
          <section className="wx-panel">
            <header className="wx-panel__head"><h2>Rechte</h2></header>
            <ul>
              <li>Jeder Ort behält sein heutiges Recht. Wer nur Bildschirme darf, sieht im Dialog nur die Bildschirme.</li>
              <li>Der Kiosk hat dafür noch kein Recht. Er bekommt dasselbe wie die Bildschirme.</li>
            </ul>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
