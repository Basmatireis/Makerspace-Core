import { useRef, useState } from 'react';
import {
  MenuButton,
  MenuItem,
  MenuItemDivider,
  OverflowMenu,
  OverflowMenuItem,
  TableBody,
  TableCell,
  TableRow,
  Toggle,
} from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { NotificationCatalog, NotificationRule } from '../../api/generated/models';
import {
  deleteOwnNotificationSubscription,
  updateOwnNotificationSubscription,
} from '../../api/generated/notification-rules/notification-rules';
import { StackCard } from '../../app/components/CardList';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { useNotify } from '../../app/toasts';
import { saveProblem } from '../notificationcenter/queries';
import { draftFromRule, toInput, type RuleDraft } from '../notificationcenter/ruleModel';
import { personalSubscriptionPath } from '../notificationcenter/RuleEditorPage';
import { summaryText } from '../notificationcenter/ruleText';
import { NotificationGroupHead } from './NotificationsView';
import { myNotificationKeys } from './queries';
import { startersFor } from './starters';

/** The rules somebody made for themselves, as a group of the notifications table. */
export function OwnRulesGroup({ catalog, rules }: { catalog: NotificationCatalog; rules: NotificationRule[] }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [deleting, setDeleting] = useState<NotificationRule | null>(null);
  const launcher = useRef<HTMLElement | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: myNotificationKeys.subscriptions() });

  const toggle = useMutation({
    mutationFn: ({ rule, enabled }: { rule: NotificationRule; enabled: boolean }) =>
      updateOwnNotificationSubscription(rule.id, {
        expectedVersion: rule.version,
        ...toInput({ ...draftFromRule(rule), enabled }),
      }),
    onSuccess: (_rule, { rule, enabled }) =>
      notify({ kind: 'success', title: `“${rule.name}” is ${enabled ? 'on' : 'off'}` }),
    onError: (error) => {
      const { title, message } = saveProblem(error, 'Subscription');
      notify({ kind: 'error', title, subtitle: message });
    },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (rule: NotificationRule) =>
      deleteOwnNotificationSubscription(rule.id, { expectedVersion: rule.version }),
    onSuccess: async (_result, rule) => {
      await refresh();
      setDeleting(null);
      notify({ kind: 'success', title: `“${rule.name}” deleted` });
    },
  });
  if (rules.length === 0) return null;

  return (
    <>
      <TableBody>
        <NotificationGroupHead title="Your own" columns={4} />
        {rules.map((rule) => (
          <TableRow key={rule.id}>
            <TableCell>
              <span className="mn-rule">
                {rule.name}
                <small>{summaryText(catalog, rule.definition)}</small>
              </span>
            </TableCell>
            <TableCell colSpan={3} className="mn-table__own">
              <span>
                <Toggle
                  id={`mn-own-${rule.id}`}
                  size="sm"
                  hideLabel
                  aria-label={rule.name}
                  labelA="Off"
                  labelB="On"
                  toggled={rule.enabled}
                  disabled={toggle.isPending}
                  onToggle={(enabled) => toggle.mutate({ rule, enabled })}
                />
                <OverflowMenu
                  size="md"
                  flipped
                  iconDescription={`More for ${rule.name}`}
                  ref={(node) => {
                    if (node && deleting?.id === rule.id) launcher.current = node;
                  }}
                >
                  <OverflowMenuItem
                    itemText="Edit"
                    onClick={() => void navigate(`${personalSubscriptionPath}/${rule.id}`)}
                  />
                  <OverflowMenuItem isDelete hasDivider itemText="Delete" onClick={() => setDeleting(rule)} />
                </OverflowMenu>
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      <DestructiveActionDialog
        open={deleting !== null}
        title={`Delete “${deleting?.name ?? ''}”?`}
        fate="permanent"
        confirmLabel="Delete"
        pending={remove.isPending}
        error={remove.isError ? saveProblem(remove.error, 'Subscription').message : undefined}
        launcherButtonRef={launcher}
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() => deleting && remove.mutate(deleting)}
      >
        <p>You won&apos;t get these messages any more.</p>
      </DestructiveActionDialog>
    </>
  );
}

/** Starts a new rule of one's own, from a ready-made one or empty. Both open in the editor. */
export function AddOwnRuleCard({ catalog }: { catalog: NotificationCatalog }) {
  const navigate = useNavigate();
  const openEditor = (starter?: RuleDraft) =>
    void navigate(`${personalSubscriptionPath}/new`, starter ? { state: { starter } } : undefined);
  const starters = startersFor(catalog);
  return (
    <StackCard title="Add your own">
      <p className="person-quiet">Get a message when something happens that matters to you.</p>
      <div>
        <MenuButton label="Add notification" kind="tertiary" size="md">
          {starters.map((starter) => (
            <MenuItem key={starter.key} label={starter.name} onClick={() => openEditor(starter.draft)} />
          ))}
          {starters.length > 0 && <MenuItemDivider />}
          <MenuItem label="Something else…" onClick={() => openEditor()} />
        </MenuButton>
      </div>
    </StackCard>
  );
}
