import { queryOptions } from '@tanstack/react-query';
import { listOwnDevices } from '../../api/generated/authentication/authentication';
import { readPushDevice } from './pushDevice';

export const pushDeviceQuery = () => queryOptions({ queryKey: ['push', 'device'], queryFn: readPushDevice });

export const ownDevicesQuery = () =>
  queryOptions({ queryKey: ['auth', 'devices'], queryFn: ({ signal }) => listOwnDevices({ signal }) });
