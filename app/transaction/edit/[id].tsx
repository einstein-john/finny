import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { TransactionForm } from '../../../src/ui/features/transactions/TransactionForm';

export default function EditTransaction() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TransactionForm editId={String(id)} />;
}
