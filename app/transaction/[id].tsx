import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { TransactionDetailScreen } from '../../src/ui/features/transactions/TransactionDetailScreen';

export default function TransactionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TransactionDetailScreen id={String(id)} />;
}
