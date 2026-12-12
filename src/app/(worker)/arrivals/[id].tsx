import { useLocalSearchParams } from 'expo-router';
import { ArrivalScreen } from '@/components/Arrivals';
export default function WorkerArrival() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ArrivalScreen id={id} base="/arrivals" />;
}
