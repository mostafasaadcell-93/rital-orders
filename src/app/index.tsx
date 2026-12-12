import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { ownerLike } from '@/lib/types';

// Sends everyone to the right place: welcome, owner branches/orders, or worker jobs.
export default function Index() {
  const { session, profile, branchId } = useAuth();
  if (session && profile?.active && ownerLike(profile.role)) return <Redirect href={branchId ? '/orders' : '/branches'} />;
  if (session && profile?.active && profile.role === 'employee' && profile.branch_id) return <Redirect href="/orders" />;
  if (session && profile?.active && profile.role === 'worker') return <Redirect href="/jobs" />;
  if (session && profile?.active && profile.role === 'accountant') return <Redirect href="/money" />;
  if (session && profile?.active && profile.role === 'delivery') return <Redirect href="/dispatch" />;
  return <Redirect href="/welcome" />;
}
