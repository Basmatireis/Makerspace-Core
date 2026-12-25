/** The settings page of what is set up once for all machines: processes and printer error codes. */
export const machineSetupPath = (tab?: 'errors') => `/settings/machines${tab ? `?tab=${tab}` : ''}`;
