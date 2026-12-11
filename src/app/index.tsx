import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth';

// Sends everyone to the right place: welcome, owner branches/orders, or worker jobs.
export default function Index() {
  const { session, profile, branchId } = useAuth();
  if (session && profile?.active && profile.role === 'owner') return <Redirect href={branchId ? '/orders' : '/branches'} />;
  if (session && profile?.active && profile.role === 'employee' && profile.branch_id) return <Redirect href="/orders" />;
  if (session && profile?.active && profile.role === 'worker') return <Redirect href="/jobs" />;
  if (session && profile?.active && profile.role === 'accountant') return <Redirect href="/money" />;
  return <Redirect href="/welcome" />;
}
