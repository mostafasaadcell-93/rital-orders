import { useLocalSearchParams } from 'expo-router';
import { ArrivalsList } from '@/components/Arrivals';
// 📥 owner / supervisor: everything that came to the warehouse without a client (?factory=id: one factory)
export default function OwnerWarehouse() {
  const { factory } = useLocalSearchParams<{ factory?: string }>();
  return <ArrivalsList base="/warehouse" factoryId={factory || undefined} />;
}
