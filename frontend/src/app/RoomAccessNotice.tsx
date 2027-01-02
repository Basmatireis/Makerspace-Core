import { InlineNotification } from '@carbon/react';

/** What somebody recorded as having no room access can still do in the app. */
export function RoomAccessNotice() {
  return (
    <InlineNotification
      className="app-notice"
      kind="info"
      lowContrast
      hideCloseButton
      title="You have no room access at the moment"
      subtitle="Until it is recorded again you can read in the app and sign up for open days and events, but not change anything else."
    />
  );
}
