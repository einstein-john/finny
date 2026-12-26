import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, Pressable, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { ChatContext, ChatDecision, ToolCall } from '../../../contracts/chat';
import type { Transaction } from '../../../contracts/services';
import { createKeywordEngine, EXAMPLE_PHRASES } from '../../../chat/keywordEngine';
import { uuidv4 } from '../../../domain/ids';
import type { TranslateFn } from '../../../i18n';
import { useT } from '../../../i18n/react';
import { fonts, useTheme } from '../../theme';
import { useChatEngine } from '../../providers/RuntimeProvider';
import { TransactionRow, useBaseData } from '../shared/base';
import { hasFeature, track, useServices } from '../shared/deps';
import { minorToInput, monthStartOf, shortDate, signedMoney, money, todayISO } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { Btn, Card, Chip, EmptyState, ErrorNotice, Glyph, Header, Page, T } from '../shared/ui';
import { DuplicateSheet } from '../transactions/DuplicateSheet';
import { executeRead, executeWrite, lastTransaction } from './chatTools';
import { asAsyncEngine, decideTurn, type EngineInfo } from './decide';

/**
 * MVP: chat history lives in component memory only. Persisted chat_messages and sessions arrive with the
 * chat-sync work (ADR-018). Message text is never sent to analytics.
 *
 * Engine: `useChatEngine()` returns the optional on-device model (with keyword fallback) only when the feature flag
 * and the chat toggle are on; otherwise the keyword engine answers, exactly as before. Whatever engine decides,
 * a write tool is only ever executed from the Confirm tap on its draft card (see decide.ts).
 *
 * Localisation: the engines return finished English reply text (ADR-005 is English only), so questions, replies and
 * suggestions are shown as given. Texts that this screen and chatTools compose are localised.
 */

type Option = { id: string; label: string };
type DraftStatus = 'proposed' | 'confirmed' | 'discarded' | 'edited';
type Msg =
  | { id: string; role: 'user'; text: string }
  | { id: string; role: 'bot'; text: string; suggestions?: string[]; options?: Option[]; budgetLine?: string; txs?: Transaction[]; scan?: boolean }
  | { id: string; role: 'draft'; call: ToolCall; summary: string; engine: EngineInfo['engine']; target?: Transaction; status: DraftStatus; result?: string; undoId?: string; error?: string };

type Draft = Extract<Msg, { role: 'draft' }>;

const keywordEngine = asAsyncEngine(createKeywordEngine());

export function ChatScreen() {
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const llmEngine = useChatEngine(); // null unless the optional on-device model is switched on (default OFF)
  const engine = llmEngine ?? keywordEngine;
  const baseQ = useBaseData();
  const base = baseQ.data;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [duplicate, setDuplicate] = useState<{ msgId: string; similar: Transaction } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [engineInfo, setEngineInfo] = useState<EngineInfo | null>(null);
  const pendingBase = useRef<string | null>(null);
  const inFlight = useRef(new Set<string>());
  const turn = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const list = useRef<FlatList<Msg>>(null);

  const ctx: ChatContext | null = useMemo(() => {
    if (!base || !base.defaultAccount) return null;
    return {
      today: todayISO(),
      defaultCurrency: base.currency,
      defaultAccountId: base.defaultAccount.id,
      accounts: base.accounts.map((a) => ({ id: a.id, name: a.name })),
      categories: base.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    };
  }, [base]);

  const push = useCallback((...m: Msg[]) => {
    setMessages((prev) => [...prev, ...m]);
    setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50);
  }, []);
  // Keep the latest message in view when the keyboard shrinks the list.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => list.current?.scrollToEnd({ animated: true }));
    return () => sub.remove();
  }, []);
  const patch = useCallback((id: string, p: Partial<Draft>) => {
    setMessages((prev) => prev.map((m) => (m.id === id && m.role === 'draft' ? { ...m, ...p } : m)));
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; turn.current?.abort(); };
  }, []);

  const cancelTurn = useCallback(() => { turn.current?.abort(); }, []);

  const applyDecision = useCallback((decision: ChatDecision, combined: string, who: EngineInfo['engine']) => {
    if (!base) return;
    switch (decision.type) {
      case 'ask':
        pendingBase.current = combined;
        push({ id: uuidv4(), role: 'bot', text: decision.question, options: decision.options });
        break;
      case 'reply':
        track('chat_no_match');
        push({ id: uuidv4(), role: 'bot', text: decision.text, suggestions: decision.suggestions });
        break;
      case 'draft': {
        const target = decision.call.name === 'delete_transaction' ? lastTransaction(services) : undefined;
        if (decision.call.name === 'delete_transaction' && !target) {
          push({ id: uuidv4(), role: 'bot', text: t('chat.noTransactionsToDelete') });
          break;
        }
        // Always a proposal: nothing is written until the user taps Confirm on this card.
        push({ id: uuidv4(), role: 'draft', call: decision.call, summary: decision.summary, engine: who, target, status: 'proposed' });
        break;
      }
      case 'run': {
        // Read-only / navigation tools run immediately. Nothing is written.
        try {
          const out = executeRead(decision.call, services, base.currency, base.categoryName);
          if (out.type === 'text') push({ id: uuidv4(), role: 'bot', text: out.text, budgetLine: out.budgetLine });
          else if (out.type === 'list') push({ id: uuidv4(), role: 'bot', text: out.text, txs: out.transactions });
          else if (out.type === 'navigate') {
            if (hasFeature('receipt_scan')) {
              push({ id: uuidv4(), role: 'bot', text: out.text, scan: true });
              router.push(out.to);
            } else push({ id: uuidv4(), role: 'bot', text: t('chat.scanUnavailable') });
          } else push({ id: uuidv4(), role: 'bot', text: t('chat.help.intro'), suggestions: [...EXAMPLE_PHRASES] });
        } catch (e) {
          push({ id: uuidv4(), role: 'bot', text: e instanceof Error ? e.message : t('chat.error.generic') });
        }
        break;
      }
    }
  }, [base, services, push, router, t]);

  const submit = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !ctx || !base || turn.current) return; // one turn at a time
    setInput('');
    track('chat_message_sent'); // event only: message text is never sent to analytics
    const controller = new AbortController();
    turn.current = controller;
    if (llmEngine) setThinking(true);
    push({ id: uuidv4(), role: 'user', text: trimmed });

    // The engines are stateless: a follow-up answer is re-sent together with the question it completes.
    // A cancelled turn leaves that pending state exactly as it was.
    decideTurn(engine, trimmed, pendingBase.current, ctx, controller.signal).then(
      (res) => ({ res, failed: false }),
      () => ({ res: null, failed: true }),
    ).then(({ res, failed }) => {
      turn.current = null;
      if (!mounted.current) return;
      setThinking(false);
      if (failed) { push({ id: uuidv4(), role: 'bot', text: t('chat.error.generic') }); return; }
      if (res === null) { push({ id: uuidv4(), role: 'bot', text: t('chat.cancelled') }); return; }
      setEngineInfo(res.info);
      pendingBase.current = null;
      applyDecision(res.decision, res.combined, res.info.engine);
    });
  }, [ctx, base, engine, llmEngine, push, applyDecision, t]);

  const confirm = useCallback((m: Draft, confirmedNotDuplicate = false) => {
    if (m.status !== 'proposed' || inFlight.current.has(m.id)) return;
    inFlight.current.add(m.id);
    const source = m.engine === 'llm' ? 'chat_llm' : 'chat_keyword';
    const out = executeWrite(m.call, m.id, services, { confirmedNotDuplicate, deleteTargetId: m.target?.id, source });
    inFlight.current.delete(m.id);
    if (out.status === 'done') {
      patch(m.id, { status: 'confirmed', result: out.text, undoId: m.call.name === 'delete_transaction' ? out.undoTransactionId : undefined, error: undefined });
      track('chat_draft_confirmed');
      if (m.call.name === 'add_transaction') track('transaction_added', { source, kind: m.call.args.kind });
      else if (m.call.name === 'set_budget') track('budget_set');
      notifyDataChanged();
      setDuplicate(null);
    } else if (out.status === 'duplicate') {
      setDuplicate({ msgId: m.id, similar: out.similar });
    } else {
      patch(m.id, { error: out.text });
    }
  }, [services, patch]);

  const edit = (m: Draft) => {
    if (m.call.name === 'add_transaction') {
      const a = m.call.args;
      patch(m.id, { status: 'edited' });
      router.push({
        pathname: '/transaction/new',
        params: {
          kind: a.kind, amount: minorToInput(a.amountMinor, a.currency), currency: a.currency, accountId: a.accountId,
          categoryId: a.categoryId ?? '', date: a.occurredOn, merchant: a.merchant ?? '', note: a.note ?? '',
        },
      });
    } else if (m.call.name === 'set_budget') {
      const a = m.call.args;
      patch(m.id, { status: 'edited' });
      router.push({ pathname: '/budget/set', params: { month: a.periodStart, categoryId: a.categoryId ?? '', amount: minorToInput(a.amountMinor, a.currency) } });
    }
  };

  const undoDelete = (m: Draft) => {
    if (!m.undoId) return;
    services.transactions.undoDelete(m.undoId);
    patch(m.id, { undoId: undefined, result: t('chat.deleteUndone') });
    notifyDataChanged();
  };

  if (!hasFeature('chat_keyword')) {
    return <Page><Header title={t('chat.title')} large /><EmptyState title={t('chat.unavailable.title')} body={t('chat.unavailable.body')} /></Page>;
  }
  if (baseQ.error) return <Page><Header title={t('chat.title')} large /><ErrorNotice message={baseQ.error} onRetry={baseQ.reload} /></Page>;
  if (base && !base.defaultAccount) {
    return (
      <Page><Header title={t('chat.title')} large />
        <EmptyState title={t('chat.noAccount.title')} body={t('chat.noAccount.body')}>
          <Btn title={t('chat.noAccount.action')} onPress={() => router.push('/accounts')} />
        </EmptyState>
      </Page>
    );
  }

  const dupMsg = duplicate ? messages.find((m) => m.id === duplicate.msgId) : undefined;
  // Shown only while the optional on-device model is switched on; with the flag off the screen looks as it always did.
  const engineLabel = llmEngine && engineInfo
    ? t(engineInfo.engine === 'llm' && !engineInfo.fellBack ? 'chat.engine.llm' : 'chat.engine.keyword')
    : null;

  return (
    <Page>
      <Header title={t('chat.title')} large />
      <View style={{ flex: 1 }}>
        {messages.length === 0 ? (
          <EmptyState title={t('chat.empty.title')} body={t('chat.empty.body')}>
            {EXAMPLE_PHRASES.slice(0, 4).map((p) => <Chip key={p} label={p} onPress={() => submit(p)} />)}
          </EmptyState>
        ) : (
          <FlatList
            ref={list} data={messages} keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: 20, gap: 12 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            renderItem={({ item }) => (
              <Bubble
                m={item} base={base} onSend={submit} onConfirm={confirm} onDiscard={(d) => { patch(d.id, { status: 'discarded' }); track('chat_draft_discarded'); }}
                onEdit={edit} onUndo={undoDelete} onOpenTx={(id) => router.push(`/transaction/${id}`)}
              />
            )}
          />
        )}
        {thinking || engineLabel ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 4 }}>
            {thinking ? (
              <>
                <T v="small" accessibilityLiveRegion="polite">{t('chat.thinking')}</T>
                <Btn title={t('chat.cancel')} kind="ghost" onPress={cancelTurn} />
              </>
            ) : engineLabel ? (
              <T v="small" accessibilityLabel={t('chat.engine.a11y', { engine: engineLabel })}>{engineLabel}</T>
            ) : null}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
          <TextInput
            accessibilityLabel={t('chat.input.a11y')} placeholder={t('chat.input.placeholder', { example: EXAMPLE_PHRASES[0] })} placeholderTextColor={colors.textMuted} keyboardAppearance={scheme}
            value={input} onChangeText={setInput} onSubmitEditing={() => submit(input)} returnKeyType="send" submitBehavior="submit"
            style={{ flex: 1, minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.fieldBorder, paddingHorizontal: 16, fontSize: 16, color: colors.ink, fontFamily: fonts.body }}
          />
          <Pressable
            accessibilityRole="button" accessibilityLabel={t('chat.send')} accessibilityState={{ disabled: !input.trim() || !ctx || thinking }}
            disabled={!input.trim() || !ctx || thinking} onPress={() => submit(input)}
            style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: input.trim() && ctx && !thinking ? 1 : 0.45 }}
          >
            <Glyph color={colors.onPrimary}>{'➤'}</Glyph>
          </Pressable>
        </View>
      </View>
      <DuplicateSheet
        similar={duplicate?.similar ?? null} base={base}
        onAddAnyway={() => { if (dupMsg && dupMsg.role === 'draft') confirm(dupMsg, true); }}
        onCancel={() => setDuplicate(null)}
      />
    </Page>
  );
}

function Bubble({
  m, base, onSend, onConfirm, onDiscard, onEdit, onUndo, onOpenTx,
}: {
  m: Msg; base: ReturnType<typeof useBaseData>['data'];
  onSend: (text: string) => void;
  onConfirm: (d: Draft) => void; onDiscard: (d: Draft) => void;
  onEdit: (d: Draft) => void; onUndo: (d: Draft) => void;
  onOpenTx: (id: string) => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  if (m.role === 'user') {
    return (
      <View style={{ alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: colors.primary, borderRadius: 18, borderBottomRightRadius: 4, paddingHorizontal: 14, paddingVertical: 10 }}>
        <T accessibilityLabel={t('chat.user.a11y', { text: m.text })} style={{ color: colors.onPrimary }}>{m.text}</T>
      </View>
    );
  }
  if (m.role === 'bot') {
    return (
      <View style={{ alignSelf: 'flex-start', maxWidth: '92%', gap: 8 }}>
        <View style={{ backgroundColor: colors.cardBg, borderRadius: 18, borderBottomLeftRadius: 4, paddingHorizontal: 14, paddingVertical: 10, gap: 6 }}>
          <T accessibilityLabel={t('chat.bot.a11y', { text: m.text })}>{m.text}</T>
          {m.budgetLine ? <T v="small">{m.budgetLine}</T> : null}
          {m.txs && base ? m.txs.map((tx) => <TransactionRow key={tx.id} tx={tx} base={base} onPress={() => onOpenTx(tx.id)} />) : null}
        </View>
        {m.options?.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {m.options.map((o) => <Chip key={o.id} label={o.label} onPress={() => onSend(o.label)} />)}
          </View>
        ) : null}
        {m.suggestions?.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {m.suggestions.map((s) => <Chip key={s} label={s} onPress={() => onSend(s)} />)}
          </View>
        ) : null}
      </View>
    );
  }
  return <DraftCard m={m} base={base} onConfirm={onConfirm} onDiscard={onDiscard} onEdit={onEdit} onUndo={onUndo} />;
}

function rowsFor(m: Draft, base: ReturnType<typeof useBaseData>['data'], t: TranslateFn): { title: string; rows: [string, string][] } {
  const c = m.call;
  if (c.name === 'add_transaction') {
    const a = c.args;
    return {
      title: t(a.kind === 'expense' ? 'chat.draft.title.expense' : 'chat.draft.title.income'),
      rows: [
        [t('chat.row.amount'), money(a.amountMinor, a.currency)],
        [t('chat.row.category'), base?.categoryName(a.categoryId) ?? t('chat.value.uncategorised')],
        [t('chat.row.date'), shortDate(a.occurredOn)],
        [t('chat.row.account'), base?.accountName(a.accountId) ?? ''],
      ],
    };
  }
  if (c.name === 'set_budget') {
    const a = c.args;
    return {
      title: t('chat.draft.title.budget'),
      rows: [
        [t('chat.row.for'), a.categoryId ? base?.categoryName(a.categoryId) ?? t('chat.value.category') : t('chat.value.overall')],
        [t('chat.row.month'), monthStartOf(a.periodStart).slice(0, 7)],
        [t('chat.row.amount'), money(a.amountMinor, a.currency)],
      ],
    };
  }
  const target = m.target;
  return {
    title: t('chat.draft.title.delete'),
    rows: target
      ? [
        [t('chat.row.transaction'), target.merchant ?? target.note ?? base?.categoryName(target.categoryId) ?? t('chat.value.transaction')],
        [t('chat.row.amount'), signedMoney(target.kind, target.amountMinor, target.currency)],
        [t('chat.row.date'), shortDate(target.occurredOn)],
      ]
      : [[t('chat.row.transaction'), t('chat.value.mostRecent')]],
  };
}

function DraftCard({ m, base, onConfirm, onDiscard, onEdit, onUndo }: {
  m: Draft; base: ReturnType<typeof useBaseData>['data'];
  onConfirm: (d: Draft) => void; onDiscard: (d: Draft) => void; onEdit: (d: Draft) => void; onUndo: (d: Draft) => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const { title, rows } = rowsFor(m, base, t);
  const proposed = m.status === 'proposed';
  const statusWord = t(`chat.draft.status.${m.status}`);
  return (
    <View style={{ alignSelf: 'flex-start', width: '92%', gap: 8 }}>
      <T accessibilityLabel={t('chat.draft.intro.a11y')}>{proposed ? t('chat.draft.intro') : title}</T>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T v="bodyMedium" accessibilityRole="header">{title}</T>
          <View style={{ borderRadius: 10, borderWidth: 1, borderColor: colors.fieldBorder, paddingHorizontal: 8, paddingVertical: 2 }}><T v="small">{statusWord}</T></View>
        </View>
        {rows.map(([k, v]) => (
          <View key={k} accessible accessibilityLabel={t('chat.draft.row.a11y', { label: k, value: v })} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 28 }}>
            <T v="small">{k}</T><T v="bodyMedium" style={{ flexShrink: 1, textAlign: 'right' }}>{v}</T>
          </View>
        ))}
        {proposed ? <T v="small">{t('chat.draft.note')}</T> : null}
        {m.result ? <T v="bodyMedium" accessibilityLiveRegion="polite">{m.result}</T> : null}
        {m.error ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{m.error}</T> : null}
      </Card>
      {proposed ? (
        <View style={{ gap: 8 }}>
          <Btn title={t('chat.draft.confirm')} onPress={() => onConfirm(m)} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {m.call.name !== 'delete_transaction' ? <View style={{ flex: 1 }}><Btn title={t('chat.draft.edit')} kind="secondary" onPress={() => onEdit(m)} /></View> : null}
            <View style={{ flex: 1 }}><Btn title={t('chat.draft.discard')} kind="secondary" onPress={() => onDiscard(m)} /></View>
          </View>
        </View>
      ) : m.undoId ? (
        <Btn title={t('chat.draft.undo')} kind="secondary" onPress={() => onUndo(m)} />
      ) : null}
    </View>
  );
}
