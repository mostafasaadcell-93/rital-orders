import { useLocalSearchParams } from 'expo-router';
import { ArrivalScreen } from '@/components/Arrivals';
export default function OwnerArrival() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ArrivalScreen id={id} base="/warehouse" />;
}
