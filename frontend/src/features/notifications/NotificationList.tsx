import './styles.scss';
import {
  Button,
  ContainedList,
  ContainedListItem,
  IconButton,
  InlineNotification,
  SkeletonText,
  Tag,
} from '@carbon/react';
import { CheckmarkFilled, Close, ErrorFilled, InformationFilled, WarningAltFilled } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment } from 'react';
import type { Notification } from '../../api/generated/models';
import {
  dismissNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../api/generated/notifications/notifications';
import { useNow } from '../../app/useNow';
import { parseInvitationLink } from '../events/invitation';
import { InvitationActions } from './InvitationActions';
import { useOpenNotification } from './openNotification';
import { notificationKeys, notificationListQuery, PANEL_PAGE_SIZE } from './queries';
import { relativeTime } from './relativeTime';

const LEVEL_ICONS = {
  info: { Icon: InformationFilled, label: 'Information' },
  success: { Icon: CheckmarkFilled, label: 'Success' },
  warning: { Icon: WarningAltFilled, label: 'Warning' },
  error: { Icon: ErrorFilled, label: 'Error' },
} as const;

type Props = {
  /** The panel is open; the list is only fetched (and refreshed on each opening) while it is. */
  active: boolean;
  /** Called after navigating to a notification's link, so the panel closes. */
  onNavigate: () => void;
};

/** The own notifications, newest first: open one (marks it read and follows its link), dismiss, mark all read. */
export function NotificationList({ active, onNavigate }: Props) {
  const queryClient = useQueryClient();
  const openNotification = useOpenNotification();
  const now = useNow();
  const query = useQuery({ ...notificationListQuery(), enabled: active });
  const refresh = () => queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  const markAll = useMutation({ mutationFn: () => markAllNotificationsRead(), onSettled: refresh });
  const dismiss = useMutation({ mutationFn: (id: string) => dismissNotification(id), onSettled: refresh });
  const markRead = useMutation({ mutationFn: (id: string) => markNotificationRead(id), onSettled: refresh });

  const open = (item: Notification) => {
    if (openNotification(item)) onNavigate();
  };

  if (query.isPending) return <SkeletonText paragraph lineCount={4} />;
  if (query.isError) {
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title="Notifications could not be loaded"
        subtitle="Try again later."
      />
    );
  }
  const { items, total, unreadCount } = query.data;
  const failed = markAll.isError || dismiss.isError;
  return (
    <div className="notification-panel__content">
      <div className="notification-panel__toolbar">
        <h2 className="notification-panel__title">Notifications</h2>
        <Button
          kind="ghost"
          size="sm"
          disabled={unreadCount === 0 || markAll.isPending}
          onClick={() => markAll.mutate()}
        >
          Mark all as read
        </Button>
      </div>
      {failed && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="That did not work"
          subtitle="Check the connection and try again."
        />
      )}
      {items.length === 0 ? (
        <p className="notification-panel__empty">You have no notifications.</p>
      ) : (
        <ContainedList label="Your notifications" kind="disclosed" isInset>
          {items.map((item) => {
            const invitation = parseInvitationLink(item.link);
            return (
              <Fragment key={item.id}>
                <ContainedListItem
                  className={invitation ? 'notification-item--asks' : undefined}
                  onClick={() => open(item)}
                  action={
                    <IconButton
                      kind="ghost"
                      size="sm"
                      label={`Dismiss notification: ${item.title}`}
                      align="left"
                      disabled={dismiss.isPending}
                      onClick={() => dismiss.mutate(item.id)}
                    >
                      <Close />
                    </IconButton>
                  }
                >
                  <div className={`notification-item notification-item--${item.level}`}>
                    <span className="notification-item__heading">
                      <LevelIcon level={item.level} />
                      {!item.readAt && (
                        <Tag size="sm" type="blue">
                          New
                        </Tag>
                      )}
                      <strong className="notification-item__title">{item.title}</strong>
                    </span>
                    <span className="notification-item__body">{item.body}</span>
                    <span className="notification-item__time">{relativeTime(item.createdAt, now)}</span>
                  </div>
                </ContainedListItem>
                {invitation && (
                  <ContainedListItem className="notification-item__answer">
                    <InvitationActions
                      {...invitation}
                      now={now}
                      onAnswered={() => {
                        if (!item.readAt) markRead.mutate(item.id);
                      }}
                    />
                  </ContainedListItem>
                )}
              </Fragment>
            );
          })}
        </ContainedList>
      )}
      {total > PANEL_PAGE_SIZE && (
        <p className="notification-panel__note">
          Showing the latest {PANEL_PAGE_SIZE} of {total} notifications.
        </p>
      )}
    </div>
  );
}

function LevelIcon({ level }: { level: Notification['level'] }) {
  const { Icon, label } = LEVEL_ICONS[level];
  return (
    <Icon size={16} className={`notification-item__level notification-item__level--${level}`} aria-label={label} />
  );
}
