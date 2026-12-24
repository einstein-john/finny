import React, { useRef, useState } from 'react';
import { Image, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import type { Transaction } from '../../../contracts/services';
import { isValidDate } from '../../../domain/dates';
import { uuidv5 } from '../../../domain/ids';
import { sumMinor } from '../../../domain/money';
import { useTheme } from '../../theme';
import { useBaseData } from '../shared/base';
import { track, useServices } from '../shared/deps';
import { minorToInput, money, todayISO } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { ActionRow, KeyboardScrollView } from '../../components';
import { BottomSheet, Btn, Card, EmptyState, ErrorNotice, Field, Header, Page, SelectField, T } from '../shared/ui';
import { DuplicateSheet } from '../transactions/DuplicateSheet';
import { parseAmountInput } from '../transactions/amountInput';
import { clearReceiptSession, getReceiptSession } from './session';

const LOW_CONFIDENCE = 0.7;

/** Design: ReceiptReview. Editable fields; the transaction is created ONLY when the user taps Save. */
export function ReceiptReviewScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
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
        <Header title={t('receipts.review.title')} onBack={() => router.back()} />
        <EmptyState title={t('receipts.review.empty.title')} body={t('receipts.review.empty.body')}>
          <ActionRow
            primary={{ label: t('receipts.review.scan'), onPress: () => router.replace('/receipt/scan') }}
            secondary={{ label: t('receipts.review.manual'), onPress: () => router.replace('/transaction/new') }}
          />
        </EmptyState>
      </Page>
    );
  }
  if (baseQ.error) return <Page><Header title={t('receipts.review.title')} onBack={() => router.back()} /><ErrorNotice message={baseQ.error} onRetry={baseQ.reload} /></Page>;
  if (!base) return <Page><Header title={t('receipts.review.title')} onBack={() => router.back()} /></Page>;
  if (base.accounts.length === 0) {
    return (
      <Page><Header title={t('receipts.review.title')} onBack={() => router.back()} />
        <EmptyState title={t('receipts.review.noAccount.title')} body={t('receipts.review.noAccount.body')}>
          <Btn title={t('receipts.review.noAccount.action')} onPress={() => router.push('/accounts')} />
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
  const warn = (value: number, what: 'merchant' | 'date' | 'total'): string | null => (session.fromOcr && value < LOW_CONFIDENCE ? t(`receipts.warn.${what}`) : null);
  const expenseCategories = base.categories.filter((c) => c.kind === 'expense');

  const save = (confirmedNotDuplicate: boolean) => {
    if (submitting.current) return;
    const next: typeof errors = {};
    if ('error' in parsedTotal) next.total = parsedTotal.error;
    else if (draft.currency !== currency && session.fromOcr) {
      next.form = t('receipts.error.currencyMismatch', { receiptCurrency: draft.currency, account: account.name, currency });
    }
    if (!isValidDate(dateText)) next.date = t('receipts.error.date');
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
      setErrors({ form: e instanceof Error ? e.message : t('receipts.error.save') });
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
    <Page
      safeBottom
      footer={
        <>
          {errors.form ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{errors.form}</T> : null}
          <ActionRow
            primary={{ label: t('receipts.save'), loading: busy, onPress: () => save(false) }}
            secondary={{ label: t('receipts.discard'), onPress: discard }}
          />
        </>
      }
    >
      <Header
        title={t('receipts.review.title')} onBack={() => router.back()}
        right={session.imageUri ? <Btn title={t('receipts.review.photo')} kind="ghost" accessibilityLabel={t('receipts.review.photo.a11y')} onPress={() => setShowPhoto(true)} /> : undefined}
      />
      <KeyboardScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 16 }}>
          {!session.fromOcr ? (
            <Card style={{ gap: 4 }} >
              <T v="bodyMedium">{t('receipts.review.manualNotice.title')}</T>
              <T v="small">
                {!session.imageUri
                  ? t('receipts.review.manualNotice.noPhoto')
                  : session.engineId === 'stub'
                    ? t('receipts.review.manualNotice.unreadable')
                    : t('receipts.review.manualNotice.noText')}
              </T>
            </Card>
          ) : null}
          <Field label={t('receipts.field.merchant')} value={merchant} onChangeText={setMerchant} placeholder={t('receipts.field.optional')} warn={warn(conf.merchant, 'merchant')} hint={session.fromOcr && conf.merchant >= LOW_CONFIDENCE ? t('receipts.hint.clear') : undefined} />
          <Field
            label={t('receipts.field.date')} value={dateText} onChangeText={setDateText} autoCapitalize="none" keyboardType="numbers-and-punctuation"
            error={errors.date} warn={warn(conf.date, 'date')} hint={session.fromOcr && conf.date >= LOW_CONFIDENCE ? t('receipts.hint.clear') : undefined}
          />
          <Field
            label={t('receipts.field.total')} value={totalText} onChangeText={setTotalText} keyboardType="decimal-pad" placeholder="0.00"
            error={errors.total} warn={warn(conf.total, 'total')} hint={session.fromOcr && conf.total >= LOW_CONFIDENCE ? t('receipts.hint.clear') : t('receipts.hint.currency', { currency })}
          />
          {mismatch && itemsSum !== null && 'minor' in parsedTotal ? (
            <View accessibilityRole="alert" style={{ borderWidth: 2, borderColor: colors.warning, borderRadius: 12, padding: 12, gap: 4 }}>
              <T v="bodyMedium" style={{ color: colors.warning }}>{t('receipts.mismatch.title')}</T>
              <T v="small">{t('receipts.mismatch.body', { items: money(itemsSum, currency), total: money(parsedTotal.minor, currency) })}</T>
            </View>
          ) : null}
          <SelectField
            label={t('receipts.field.account')} valueLabel={account.name} selected={account.id}
            options={base.accounts.map((a) => ({ value: a.id, label: a.name }))} onSelect={setAccountId}
          />
          <SelectField
            label={t('receipts.field.category')} valueLabel={categoryId ? base.categoryName(categoryId) : null} selected={categoryId} placeholder={t('receipts.field.uncategorised')}
            options={expenseCategories.map((c) => ({ value: c.id, label: c.name }))} onSelect={setCategoryId}
          />
          {draft.items.length > 0 ? (
            <View>
              <Btn title={t(showItems ? 'receipts.items.hide' : 'receipts.items.show', { count: draft.items.length })} kind="secondary" onPress={() => setShowItems((v) => !v)} />
              {showItems ? draft.items.map((it, i) => (
                <View key={`${i}-${it.description}`} accessible accessibilityLabel={t('receipts.item.a11y', { description: it.description, amount: money(it.totalMinor, currency) })} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, alignItems: 'center' }}>
                  <T style={{ flex: 1 }}>{it.quantity > 1 ? t('receipts.item.withQuantity', { description: it.description, quantity: it.quantity }) : it.description}</T>
                  <T v="amount">{money(it.totalMinor, currency)}</T>
                </View>
              )) : null}
            </View>
          ) : null}
      </KeyboardScrollView>
      <DuplicateSheet similar={similar} base={base} busy={busy} onAddAnyway={() => save(true)} onCancel={() => setSimilar(null)} />
      <BottomSheet visible={showPhoto} title={t('receipts.photo.title')} onClose={() => setShowPhoto(false)}>
        {session.imageUri ? <Image accessibilityLabel={t('receipts.photo.image.a11y')} source={{ uri: session.imageUri }} resizeMode="contain" style={{ width: '100%', height: 420 }} /> : null}
      </BottomSheet>
    </Page>
  );
}
