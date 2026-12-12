import { useLocalSearchParams } from 'expo-router';
import { ArrivalScreen } from '@/components/Arrivals';
export default function AccountantArrival() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ArrivalScreen id={id} base="/wh" />;
}
