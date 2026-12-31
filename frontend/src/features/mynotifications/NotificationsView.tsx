import type { ReactNode } from 'react';
import { Checkbox, TableBody, TableCell, TableHead, TableHeader, TableRow, Toggle } from '@carbon/react';
import { StickyHeadTable } from '../../app/components/StickyHeadTable';
import { Locked } from '@carbon/icons-react';
import type { NotificationReachingRule, NotificationSettings } from '../../api/generated/models';
import { ActionRow, ActionRows } from '../../app/components/ActionRows';
import { StackCard } from '../../app/components/CardList';
import { formatDate } from '../../app/dateTime';
import { LegalLinks } from '../branding/LegalLinks';
import '../users/detail/personPage.scss';
import './mynotifications.scss';

type Channel = 'in_app' | 'email';

type Props = {
  settings: NotificationSettings;
  /** The first name of somebody a staff member looks at; without it, these are the reader's own settings. */
  personName?: string;
  /** Without a handler the answers are shown, not changed. */
  onConsent?: (change: { categoryId: string; granted: boolean; name: string }) => void;
  /** Without a handler the channels are shown, not changed. */
  onRule?: (change: { ruleId: string; name: string; inApp: boolean; email: boolean }) => void;
  /** Further groups of the table, each a `TableBody` with three columns. */
  children?: ReactNode;
  /** Further cards beside the table. */
  side?: ReactNode;
};

/** What arrives and how on the left, what may be sent at all on the right. */
export function NotificationsView({ settings, personName, onConsent, onRule, children, side }: Props) {
  const own = personName === undefined;
  // A category that is not allowed sends nothing, so its rules are no choice until it is allowed again.
  const rules = settings.rules.filter((rule) => !rule.blockedByConsent);
  const order = settings.consents.map((entry) => entry.categoryId);
  const groups = [...new Map(rules.map((rule) => [rule.categoryId, rule.categoryName]))]
    .map(([id, name]) => ({ id, name, rules: rules.filter((rule) => rule.categoryId === id) }))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return (
    <div className="person-page">
      <StickyHeadTable size="lg" className="mn-table" aria-label="Notifications">
        <TableHead>
          <TableRow>
            <TableHeader>{own ? 'You hear about' : `${personName} hears about`}</TableHeader>
            <TableHeader className="mn-table__channel">App</TableHeader>
            <TableHeader className="mn-table__channel">Email</TableHeader>
          </TableRow>
        </TableHead>
        {groups.map((group) => (
          <TableBody key={group.id}>
            <NotificationGroupHead title={group.name} />
            {group.rules.map((rule) => (
              <RuleRow key={rule.ruleId} rule={rule} onRule={onRule} />
            ))}
          </TableBody>
        ))}
        {groups.length === 0 && (
          <TableBody>
            <TableRow>
              <TableCell colSpan={3}>
                {own ? 'Nothing reaches you right now.' : `Nothing reaches ${personName} right now.`}
              </TableCell>
            </TableRow>
          </TableBody>
        )}
        {children}
      </StickyHeadTable>
      <div className="person-page__side">
        <StackCard title={own ? 'We may write to you about' : `${personName} allows`}>
          <ActionRows label="Consent">
            {settings.consents.map((entry) => (
              <ActionRow key={entry.categoryId} title={entry.name} text={entry.description}>
                {entry.basis === 'required' ? (
                  <span className="mn-locked">
                    <Locked aria-hidden="true" />
                    Always
                  </span>
                ) : onConsent ? (
                  <Toggle
                    id={`mn-consent-${entry.categoryId}`}
                    size="sm"
                    hideLabel
                    aria-label={`Allow ${entry.name}`}
                    labelA="No"
                    labelB="Yes"
                    toggled={entry.granted === true}
                    onToggle={(granted) => onConsent({ categoryId: entry.categoryId, granted, name: entry.name })}
                  />
                ) : (
                  <span className="mn-answer">
                    {entry.granted === null ? 'Not answered' : entry.granted ? 'Yes' : 'No'}
                    {entry.answeredAt && <small>{formatDate(entry.answeredAt)}</small>}
                  </span>
                )}
              </ActionRow>
            ))}
          </ActionRows>
          {own ? <LegalLinks /> : <p className="person-quiet">Only {personName} can change this.</p>}
        </StackCard>
        {side}
      </div>
    </div>
  );
}

/** The heading of a group of rows. */
export function NotificationGroupHead({ title }: { title: string }) {
  return (
    <TableRow className="mn-table__group">
      <th colSpan={3} scope="rowgroup">
        {title}
      </th>
    </TableRow>
  );
}

function RuleRow({ rule, onRule }: { rule: NotificationReachingRule; onRule: Props['onRule'] }) {
  const inApp = rule.effectiveChannels.includes('in_app');
  const email = rule.effectiveChannels.includes('email');
  const box = (channel: Channel, label: string, on: boolean, other: boolean) => (
    <TableCell className="mn-table__channel">
      <Checkbox
        id={`mn-${rule.ruleId}-${channel}`}
        hideLabel
        labelText={`${rule.name}: ${label}`}
        checked={on}
        // A required rule always keeps one way to reach the person.
        disabled={!onRule || (rule.mandatory && on && !other)}
        onChange={(_event, { checked }) =>
          onRule?.({
            ruleId: rule.ruleId,
            name: rule.name,
            inApp: channel === 'in_app' ? checked : inApp,
            email: channel === 'email' ? checked : email,
          })
        }
      />
    </TableCell>
  );
  const reasons = [
    rule.triggerSummary,
    ...rule.why,
    rule.mandatory ? 'Required: one of the two has to stay on' : '',
  ].filter(Boolean);
  return (
    <TableRow>
      <TableCell>
        <span className="mn-rule">
          {rule.name}
          <small>{reasons.join('. ')}</small>
        </span>
      </TableCell>
      {box('in_app', 'in the app', inApp, email)}
      {box('email', 'by email', email, inApp)}
    </TableRow>
  );
}
