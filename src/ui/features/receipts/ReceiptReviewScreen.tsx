import React, { useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Transaction } from '../../../contracts/services';
import { isValidDate } from '../../../domain/dates';
import { uuidv5 } from '../../../domain/ids';
import { sumMinor } from '../../../domain/money';
import { colors } from '../../theme';
import { useBaseData } from '../shared/base';
import { track, useServices } from '../shared/deps';
import { minorToInput, money, todayISO } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { BottomSheet, Btn, Card, EmptyState, ErrorNotice, Field, Header, Page, SelectField, T } from '../shared/ui';
import { DuplicateSheet } from '../transactions/DuplicateSheet';
import { parseAmountInput } from '../transactions/amountInput';
import { clearReceiptSession, getReceiptSession } from './session';

const LOW_CONFIDENCE = 0.7;

/** Design: ReceiptReview. Editable fields; the transaction is created ONLY when the user taps Save. */
export function ReceiptReviewScreen() {
  const router = useRouter();
  const services = useServices();
  const baseQ = useBaseData();
  const base = baseQ.data;
  const [session] = useState(() => getReceiptSession());

  const draft = session?.draft;
  const [merchant, setMerchant] = useState(draft?.merchant ?? '');
  const [dateText, setDateText] = useState(draft?.date ?? (session?.fromOcr ? '' : todayISO()));
  const [totalText, setTotalText] = useState(draft && draft.totalMinor !== null ? minorToInput(draft.totalMinor, draft.currency) : '');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [showItems, setShowItems] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const [errors, setErrors] = useState<{ total?: string; date?: string; form?: string }>({});
  const [similar, setSimilar] = useState<Transaction | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  if (!session || !draft) {
    return (
      <Page>
        <Header title="Review receipt" onBack={() => router.back()} />
        <EmptyState title="No receipt to review" body="Scan a receipt first, or add the transaction by hand.">
          <Btn title="Scan a receipt" onPress={() => router.replace('/receipt/scan')} />
          <Btn title="Add manually" kind="secondary" onPress={() => router.replace('/transaction/new')} />
        </EmptyState>
      </Page>
    );
  }
  if (baseQ.error) return <Page><Header title="Review receipt" onBack={() => router.back()} /><ErrorNotice message={baseQ.error} onRetry={baseQ.reload} /></Page>;
  if (!base) return <Page><Header title="Review receipt" onBack={() => router.back()} /></Page>;
  if (base.accounts.length === 0) {
    return (
      <Page><Header title="Review receipt" onBack={() => router.back()} />
        <EmptyState title="Add an account first" body="Transactions belong to an account, like Cash or a card.">
          <Btn title="Add an account" onPress={() => router.push('/accounts')} />
        </EmptyState>
      </Page>
    );
  }

  const account = base.accounts.find((a) => a.id === (accountId ?? base.defaultAccount?.id)) ?? base.accounts[0];
  const currency = account.currency;
  const conf = draft.confidence;
  const parsedTotal = parseAmountInput(totalText, currency);
  const itemsSum = draft.items.length > 0 ? sumMinor(draft.items.map((i) => i.totalMinor)) : null;
  const mismatch = itemsSum !== null && 'minor' in parsedTotal && itemsSum !== parsedTotal.minor;
  const warn = (value: number, what: string): string | null => (session.fromOcr && value < LOW_CONFIDENCE ? `Check this ${what}` : null);
  const expenseCategories = base.categories.filter((c) => c.kind === 'expense');

  const save = (confirmedNotDuplicate: boolean) => {
    if (submitting.current) return;
    const next: typeof errors = {};
    if ('error' in parsedTotal) next.total = parsedTotal.error;
    else if (draft.currency !== currency && session.fromOcr) {
      next.form = `This receipt looks like ${draft.currency} but ${account.name} uses ${currency}. Pick an account in ${draft.currency}, or check the total.`;
    }
    if (!isValidDate(dateText)) next.date = 'Date must look like 2026-11-14';
    setErrors(next);
    if (Object.keys(next).length > 0 || 'error' in parsedTotal) return;

    submitting.current = true;
    setBusy(true);
    try {
      const res = services.transactions.create({
        // Deterministic id per scan session: a double tap or retry cannot create two rows.
        id: uuidv5(`receipt:${session.id}`),
        accountId: account.id, categoryId, kind: 'expense', amountMinor: parsedTotal.minor, occurredOn: dateText,
        merchant: merchant.trim() || undefined,
        source: session.fromOcr ? 'receipt_ocr' : 'manual',
        confirmedNotDuplicate: confirmedNotDuplicate || undefined,
      });
      if (res.ok) {
        if (session.fromOcr) track('receipt_confirmed');
        track('transaction_added', { source: session.fromOcr ? 'receipt_ocr' : 'manual', kind: 'expense' });
        notifyDataChanged();
        clearReceiptSession();
        router.replace(`/transaction/${res.transaction.id}`);
      } else if (res.reason === 'possible_duplicate') {
        setSimilar(res.similar);
      } else {
        setErrors({ form: res.message });
      }
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : 'Could not save. Try again.' });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const discard = () => {
    if (session.fromOcr) track('receipt_discarded');
    clearReceiptSession();
    router.replace('/');
  };

  return (
    <Page>
      <Header
        title="Review receipt" onBack={() => router.back()}
        right={session.imageUri ? <Btn title="Photo" kind="ghost" accessibilityLabel="View receipt photo" onPress={() => setShowPhoto(true)} /> : undefined}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
          {!session.fromOcr ? (
            <Card style={{ gap: 4 }} >
              <T v="bodyMedium">Enter the details yourself</T>
              <T v="small">
                {session.imageUri
                  ? 'Finny couldn’t read text from this photo. Reading receipts on this device needs a development build that this version doesn’t have yet.'
                  : 'No photo was read. Fill in the receipt details below.'}
              </T>
            </Card>
          ) : null}
          <Field label="Merchant" value={merchant} onChangeText={setMerchant} placeholder="Optional" warn={warn(conf.merchant, 'merchant')} hint={session.fromOcr && conf.merchant >= LOW_CONFIDENCE ? 'Clear on the receipt' : undefined} />
          <Field
            label="Date (YYYY-MM-DD)" value={dateText} onChangeText={setDateText} autoCapitalize="none" keyboardType="numbers-and-punctuation"
            error={errors.date} warn={warn(conf.date, 'date')} hint={session.fromOcr && conf.date >= LOW_CONFIDENCE ? 'Clear on the receipt' : undefined}
          />
          <Field
            label="Total" value={totalText} onChangeText={setTotalText} keyboardType="decimal-pad" placeholder="0.00"
            error={errors.total} warn={warn(conf.total, 'total')} hint={session.fromOcr && conf.total >= LOW_CONFIDENCE ? 'Clear on the receipt' : `Currency follows the account (${currency}).`}
          />
          {mismatch && itemsSum !== null && 'minor' in parsedTotal ? (
            <View accessibilityRole="alert" style={{ borderWidth: 2, borderColor: colors.warning, borderRadius: 12, padding: 12, gap: 4 }}>
              <T v="bodyMedium" style={{ color: colors.warning }}>{'⚠ Items don’t add up to the total'}</T>
              <T v="small">{`Items come to ${money(itemsSum, currency)}, the total is ${money(parsedTotal.minor, currency)}. Tax or rounding can explain this.`}</T>
            </View>
          ) : null}
          <SelectField
            label="Account" valueLabel={account.name} selected={account.id}
            options={base.accounts.map((a) => ({ value: a.id, label: a.name }))} onSelect={setAccountId}
          />
          <SelectField
            label="Category" valueLabel={categoryId ? base.categoryName(categoryId) : null} selected={categoryId} placeholder="Uncategorised"
            options={expenseCategories.map((c) => ({ value: c.id, label: c.name }))} onSelect={setCategoryId}
          />
          {draft.items.length > 0 ? (
            <View>
              <Btn title={`${draft.items.length} item${draft.items.length === 1 ? '' : 's'} found. ${showItems ? 'Hide' : 'Show'}`} kind="secondary" onPress={() => setShowItems((v) => !v)} />
              {showItems ? draft.items.map((it, i) => (
                <View key={`${i}-${it.description}`} accessible accessibilityLabel={`${it.description}, ${money(it.totalMinor, currency)}`} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, alignItems: 'center' }}>
                  <T style={{ flex: 1 }}>{it.quantity > 1 ? `${it.description} ×${it.quantity}` : it.description}</T>
                  <T v="amount">{money(it.totalMinor, currency)}</T>
                </View>
              )) : null}
            </View>
          ) : null}
          {errors.form ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{errors.form}</T> : null}
          <Btn title="Save transaction" busy={busy} onPress={() => save(false)} />
          <Btn title="Discard" kind="secondary" onPress={discard} />
        </ScrollView>
      </KeyboardAvoidingView>
      <DuplicateSheet similar={similar} base={base} busy={busy} onAddAnyway={() => save(true)} onCancel={() => setSimilar(null)} />
      <BottomSheet visible={showPhoto} title="Receipt photo" onClose={() => setShowPhoto(false)}>
        {session.imageUri ? <Image accessibilityLabel="Photo of the receipt" source={{ uri: session.imageUri }} resizeMode="contain" style={{ width: '100%', height: 420 }} /> : null}
      </BottomSheet>
    </Page>
  );
}
