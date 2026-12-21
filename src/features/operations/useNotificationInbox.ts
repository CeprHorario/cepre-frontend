import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthProvider';
import { notificationQueries } from './notificationQueries';

/**
 * Read-only subscribers share the header's single stream and the same account/process cache.
 * They mount the shared query options (with their `queryFn`) but never fetch on their own:
 * the stream owner fills the cache, so invalidations do not trigger a duplicate GET.
 */
export function useNotificationInbox() {
  const { user, status } = useAuth();
  const allowed = !!user && ['administrador','profesor','docente','monitor','supervisor','coordinador'].includes(user.role);
  const enabled = allowed && (!status?.maintenance || user?.role === 'administrador');
  const account = user?.id, role = user?.role;
  const cached = useQuery({ ...notificationQueries.context(account, role), enabled: false });
  const context = enabled && cached.data?.accountId === account ? cached.data : undefined;
  const options = notificationQueries.list(account, role, context?.process);
  const notices = useQuery({ ...options, enabled: false });
  return {context,notices,allowed,enabled,account,role,key:options.queryKey,headers:{'X-Class-Session-Context':context?.process,'X-Class-Session-Account':account}};
}
