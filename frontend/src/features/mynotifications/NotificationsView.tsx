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

type Channel = 'in_app' | 'push' | 'email';
type RuleChange = { ruleId: string; name: string; inApp: boolean; email: boolean; push?: boolean };

type Props = {
  settings: NotificationSettings;
  /** The first name of somebody a staff member looks at; without it, these are the reader's own settings. */
  personName?: string;
  /** Without a handler the answers are shown, not changed. */
  onConsent?: (change: { categoryId: string; granted: boolean; name: string }) => void;
  /** Without a handler the channels are shown, not changed. */
  onRule?: (change: RuleChange) => void;
  /** Shows the push column: push notifications belong to people who use the application. */
  push?: boolean;
  /** Further groups of the table, each a `TableBody` with one column per channel after the first. */
  children?: ReactNode;
  /** A card beside the table, above the consents. */
  lead?: ReactNode;
  /** Further cards beside the table, below the consents. */
  side?: ReactNode;
};

/** What arrives and how on the left, what may be sent at all on the right. */
export function NotificationsView({
  settings,
  personName,
  onConsent,
  onRule,
  push = false,
  children,
  lead,
  side,
}: Props) {
  const own = personName === undefined;
  const columns = push ? 4 : 3;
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
            {push && <TableHeader className="mn-table__channel">Push</TableHeader>}
            <TableHeader className="mn-table__channel">Email</TableHeader>
          </TableRow>
        </TableHead>
        {groups.map((group) => (
          <TableBody key={group.id}>
            <NotificationGroupHead title={group.name} columns={columns} />
            {group.rules.map((rule) => (
              <RuleRow key={rule.ruleId} rule={rule} push={push} onRule={onRule} />
            ))}
          </TableBody>
        ))}
        {groups.length === 0 && (
          <TableBody>
            <TableRow>
              <TableCell colSpan={columns}>
                {own ? 'Nothing reaches you right now.' : `Nothing reaches ${personName} right now.`}
              </TableCell>
            </TableRow>
          </TableBody>
        )}
        {children}
      </StickyHeadTable>
      <div className="person-page__side">
        {lead}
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
export function NotificationGroupHead({ title, columns }: { title: string; columns: number }) {
  return (
    <TableRow className="mn-table__group">
      <th colSpan={columns} scope="rowgroup">
        {title}
      </th>
    </TableRow>
  );
}

function RuleRow({ rule, push, onRule }: { rule: NotificationReachingRule; push: boolean; onRule: Props['onRule'] }) {
  const on = (channel: Channel) => rule.effectiveChannels.includes(channel);
  const box = (channel: Channel, label: string) => (
    <TableCell className="mn-table__channel">
      <Checkbox
        id={`mn-${rule.ruleId}-${channel}`}
        hideLabel
        labelText={`${rule.name}: ${label}`}
        checked={on(channel)}
        // A required rule always keeps one way to reach the person.
        disabled={!onRule || (rule.mandatory && on(channel) && rule.effectiveChannels.length === 1)}
        onChange={(_event, { checked }) =>
          onRule?.({
            ruleId: rule.ruleId,
            name: rule.name,
            inApp: channel === 'in_app' ? checked : on('in_app'),
            email: channel === 'email' ? checked : on('email'),
            // Without the column nobody chose anything about push.
            ...(push && { push: channel === 'push' ? checked : on('push') }),
          })
        }
      />
    </TableCell>
  );
  const reasons = [
    rule.triggerSummary,
    ...rule.why,
    rule.mandatory ? 'Required: one of them has to stay on' : '',
  ].filter(Boolean);
  return (
    <TableRow>
      <TableCell>
        <span className="mn-rule">
          {rule.name}
          <small>{reasons.join('. ')}</small>
        </span>
      </TableCell>
      {box('in_app', 'in the app')}
      {push && box('push', 'by push')}
      {box('email', 'by email')}
    </TableRow>
  );
}
