import { queryOptions } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { Notification, OperationsContext, Page } from './useOperations';

/**
 * Single source for the notification cache entries (H24).
 * The header stream (`useNotifications`) fills them with `setQueryData`; every subscriber
 * mounts them with these options so React Query always has a `queryFn` for the key.
 * Use the prefixes (`notificationKeys.all` / `notificationKeys.contexts`) to invalidate.
 */
export const notificationKeys = {
  all: ['notifications'] as const,
  contexts: ['notification-context'] as const,
  context: (account: string | undefined, role: string | undefined) => ['notification-context', account, role] as const,
  list: (account: string | undefined, role: string | undefined, process: string | undefined) => ['notifications', account, role, process] as const,
};

export const notificationQueries = {
  /** Authorized account/process for the notifications of the signed-in user. */
  context: (account: string | undefined, role: string | undefined) => queryOptions({
    queryKey: notificationKeys.context(account, role),
    queryFn: async ({ signal }) => (await api.get<OperationsContext>('/operations/notifications/context', { signal })).data,
    staleTime: Infinity,
  }),
  /** Page of notifications for that account/process; the headers are preconditions, not selectors. */
  list: (account: string | undefined, role: string | undefined, process: string | undefined) => queryOptions({
    queryKey: notificationKeys.list(account, role, process),
    queryFn: async ({ signal }) => {
      if (!account || !process) throw new Error('Verifica primero la cuenta y el proceso autorizado.');
      return (await api.get<Page<Notification>>('/operations/notifications', { signal, headers: { 'X-Class-Session-Context': process, 'X-Class-Session-Account': account } })).data;
    },
    staleTime: Infinity,
  }),
};
