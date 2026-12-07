import React, { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { ChatContext, ToolCall } from '../../../contracts/chat';
import type { Transaction } from '../../../contracts/services';
import { createKeywordEngine, EXAMPLE_PHRASES } from '../../../chat/keywordEngine';
import { uuidv4 } from '../../../domain/ids';
import { colors, fonts } from '../../theme';
import { TransactionRow, useBaseData } from '../shared/base';
import { hasFeature, track, useServices } from '../shared/deps';
import { minorToInput, monthStartOf, shortDate, signedMoney, money, todayISO } from '../shared/format';
import { notifyDataChanged } from '../shared/refresh';
import { Btn, Card, Chip, EmptyState, ErrorNotice, Glyph, Header, Page, T, ui } from '../shared/ui';
import { DuplicateSheet } from '../transactions/DuplicateSheet';
import { executeRead, executeWrite, lastTransaction } from './chatTools';

/**
 * MVP: chat history lives in component memory only. Persisted chat_messages and sessions arrive with the
 * chat-sync work (ADR-018). Message text is never sent to analytics.
 */

type Option = { id: string; label: string };
type DraftStatus = 'proposed' | 'confirmed' | 'discarded' | 'edited';
type Msg =
  | { id: string; role: 'user'; text: string }
  | { id: string; role: 'bot'; text: string; suggestions?: string[]; options?: Option[]; budgetLine?: string; txs?: Transaction[]; scan?: boolean }
  | { id: string; role: 'draft'; call: ToolCall; summary: string; target?: Transaction; status: DraftStatus; result?: string; undoId?: string; error?: string };

const engine = createKeywordEngine();

export function ChatScreen() {
  const router = useRouter();
  const services = useServices();
  const baseQ = useBaseData();
  const base = baseQ.data;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [duplicate, setDuplicate] = useState<{ msgId: string; similar: Transaction } | null>(null);
  const pendingBase = useRef<string | null>(null);
  const inFlight = useRef(new Set<string>());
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
  const patch = useCallback((id: string, p: Partial<Extract<Msg, { role: 'draft' }>>) => {
    setMessages((prev) => prev.map((m) => (m.id === id && m.role === 'draft' ? { ...m, ...p } : m)));
  }, []);

  const submit = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !ctx || !base) return;
    setInput('');
    track('chat_message_sent'); // event only: message text is never sent to analytics
    const userMsg: Msg = { id: uuidv4(), role: 'user', text: trimmed };

    // The engine is stateless: a follow-up answer is re-sent together with the question it completes.
    let decision = engine.handle(pendingBase.current ? `${pendingBase.current} ${trimmed}` : trimmed, ctx);
    if (pendingBase.current && decision.type === 'reply') decision = engine.handle(trimmed, ctx);
    const combined = pendingBase.current ? `${pendingBase.current} ${trimmed}` : trimmed;
    pendingBase.current = null;

    switch (decision.type) {
      case 'ask':
        pendingBase.current = combined;
        push(userMsg, { id: uuidv4(), role: 'bot', text: decision.question, options: decision.options });
        break;
      case 'reply':
        track('chat_no_match');
        push(userMsg, { id: uuidv4(), role: 'bot', text: decision.text, suggestions: decision.suggestions });
        break;
      case 'draft': {
        const target = decision.call.name === 'delete_transaction' ? lastTransaction(services) : undefined;
        if (decision.call.name === 'delete_transaction' && !target) {
          push(userMsg, { id: uuidv4(), role: 'bot', text: 'You have no transactions to delete.' });
          break;
        }
        push(userMsg, { id: uuidv4(), role: 'draft', call: decision.call, summary: decision.summary, target, status: 'proposed' });
        break;
      }
      case 'run': {
        // Read-only / navigation tools run immediately. Nothing is written.
        try {
          const out = executeRead(decision.call, services, base.currency, base.categoryName);
          if (out.type === 'text') push(userMsg, { id: uuidv4(), role: 'bot', text: out.text, budgetLine: out.budgetLine });
          else if (out.type === 'list') push(userMsg, { id: uuidv4(), role: 'bot', text: out.text, txs: out.transactions });
          else if (out.type === 'navigate') {
            if (hasFeature('receipt_scan')) {
              push(userMsg, { id: uuidv4(), role: 'bot', text: out.text, scan: true });
              router.push(out.to);
            } else push(userMsg, { id: uuidv4(), role: 'bot', text: 'Receipt scanning isn’t available right now.' });
          } else push(userMsg, { id: uuidv4(), role: 'bot', text: 'Here are some things to try:', suggestions: [...EXAMPLE_PHRASES] });
        } catch (e) {
          push(userMsg, { id: uuidv4(), role: 'bot', text: e instanceof Error ? e.message : 'Something went wrong.' });
        }
        break;
      }
    }
  }, [ctx, base, services, push, router]);

  const confirm = useCallback((m: Extract<Msg, { role: 'draft' }>, confirmedNotDuplicate = false) => {
    if (m.status !== 'proposed' || inFlight.current.has(m.id)) return;
    inFlight.current.add(m.id);
    const out = executeWrite(m.call, m.id, services, { confirmedNotDuplicate, deleteTargetId: m.target?.id });
    inFlight.current.delete(m.id);
    if (out.status === 'done') {
      patch(m.id, { status: 'confirmed', result: out.text, undoId: m.call.name === 'delete_transaction' ? out.undoTransactionId : undefined, error: undefined });
      track('chat_draft_confirmed');
      if (m.call.name === 'add_transaction') track('transaction_added', { source: 'chat_keyword', kind: m.call.args.kind });
      else if (m.call.name === 'set_budget') track('budget_set');
      notifyDataChanged();
      setDuplicate(null);
    } else if (out.status === 'duplicate') {
      setDuplicate({ msgId: m.id, similar: out.similar });
    } else {
      patch(m.id, { error: out.text });
    }
  }, [services, patch]);

  const edit = (m: Extract<Msg, { role: 'draft' }>) => {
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

  const undoDelete = (m: Extract<Msg, { role: 'draft' }>) => {
    if (!m.undoId) return;
    services.transactions.undoDelete(m.undoId);
    patch(m.id, { undoId: undefined, result: 'Delete undone.' });
    notifyDataChanged();
  };

  if (!hasFeature('chat_keyword')) {
    return <Page><Header title="Finny" large /><EmptyState title="Chat isn't available" body="Chat is turned off for this account right now." /></Page>;
  }
  if (baseQ.error) return <Page><Header title="Finny" large /><ErrorNotice message={baseQ.error} onRetry={baseQ.reload} /></Page>;
  if (base && !base.defaultAccount) {
    return (
      <Page><Header title="Finny" large />
        <EmptyState title="Add an account first" body="Finny needs an account to put your transactions in.">
          <Btn title="Add an account" onPress={() => router.push('/accounts')} />
        </EmptyState>
      </Page>
    );
  }

  const dupMsg = duplicate ? messages.find((m) => m.id === duplicate.msgId) : undefined;

  return (
    <Page>
      <Header title="Finny" large />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {messages.length === 0 ? (
          <EmptyState title="Ask me anything about your money" body="Try a phrase like these:">
            {EXAMPLE_PHRASES.slice(0, 4).map((p) => <Chip key={p} label={p} onPress={() => submit(p)} />)}
          </EmptyState>
        ) : (
          <FlatList
            ref={list} data={messages} keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: 20, gap: 12 }} keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Bubble
                m={item} base={base} onSend={submit} onConfirm={confirm} onDiscard={(d) => { patch(d.id, { status: 'discarded' }); track('chat_draft_discarded'); }}
                onEdit={edit} onUndo={undoDelete} onOpenTx={(id) => router.push(`/transaction/${id}`)}
              />
            )}
          />
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
          <TextInput
            accessibilityLabel="Message Finny" placeholder="Try: spent 12 on lunch yesterday" placeholderTextColor={ui.mutedText}
            value={input} onChangeText={setInput} onSubmitEditing={() => submit(input)} returnKeyType="send"
            style={{ flex: 1, minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: ui.fieldBorder, paddingHorizontal: 16, fontSize: 16, color: colors.ink, fontFamily: fonts.body }}
          />
          <Pressable
            accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: !input.trim() || !ctx }}
            disabled={!input.trim() || !ctx} onPress={() => submit(input)}
            style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: input.trim() && ctx ? 1 : 0.45 }}
          >
            <Glyph color={colors.onPrimary}>{'➤'}</Glyph>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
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
  onSend: (t: string) => void;
  onConfirm: (d: Extract<Msg, { role: 'draft' }>) => void; onDiscard: (d: Extract<Msg, { role: 'draft' }>) => void;
  onEdit: (d: Extract<Msg, { role: 'draft' }>) => void; onUndo: (d: Extract<Msg, { role: 'draft' }>) => void;
  onOpenTx: (id: string) => void;
}) {
  if (m.role === 'user') {
    return (
      <View style={{ alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: colors.primary, borderRadius: 18, borderBottomRightRadius: 4, paddingHorizontal: 14, paddingVertical: 10 }}>
        <T accessibilityLabel={`You said: ${m.text}`} style={{ color: colors.onPrimary }}>{m.text}</T>
      </View>
    );
  }
  if (m.role === 'bot') {
    return (
      <View style={{ alignSelf: 'flex-start', maxWidth: '92%', gap: 8 }}>
        <View style={{ backgroundColor: ui.card, borderRadius: 18, borderBottomLeftRadius: 4, paddingHorizontal: 14, paddingVertical: 10, gap: 6 }}>
          <T accessibilityLabel={`Finny says: ${m.text}`}>{m.text}</T>
          {m.budgetLine ? <T v="small">{m.budgetLine}</T> : null}
          {m.txs && base ? m.txs.map((t) => <TransactionRow key={t.id} tx={t} base={base} onPress={() => onOpenTx(t.id)} />) : null}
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

function rowsFor(m: Extract<Msg, { role: 'draft' }>, base: ReturnType<typeof useBaseData>['data']): { title: string; rows: [string, string][] } {
  const c = m.call;
  if (c.name === 'add_transaction') {
    const a = c.args;
    return {
      title: `Add ${a.kind}`,
      rows: [
        ['Amount', money(a.amountMinor, a.currency)],
        ['Category', base?.categoryName(a.categoryId) ?? 'Uncategorised'],
        ['Date', shortDate(a.occurredOn)],
        ['Account', base?.accountName(a.accountId) ?? ''],
      ],
    };
  }
  if (c.name === 'set_budget') {
    const a = c.args;
    return {
      title: 'Set budget',
      rows: [
        ['For', a.categoryId ? base?.categoryName(a.categoryId) ?? 'Category' : 'Overall'],
        ['Month', monthStartOf(a.periodStart).slice(0, 7)],
        ['Amount', money(a.amountMinor, a.currency)],
      ],
    };
  }
  const t = m.target;
  return {
    title: 'Delete last transaction',
    rows: t
      ? [
        ['Transaction', t.merchant ?? t.note ?? base?.categoryName(t.categoryId) ?? 'Transaction'],
        ['Amount', signedMoney(t.kind, t.amountMinor, t.currency)],
        ['Date', shortDate(t.occurredOn)],
      ]
      : [['Transaction', 'Most recent']],
  };
}

function DraftCard({ m, base, onConfirm, onDiscard, onEdit, onUndo }: {
  m: Extract<Msg, { role: 'draft' }>; base: ReturnType<typeof useBaseData>['data'];
  onConfirm: (d: typeof m) => void; onDiscard: (d: typeof m) => void; onEdit: (d: typeof m) => void; onUndo: (d: typeof m) => void;
}) {
  const { title, rows } = rowsFor(m, base);
  const proposed = m.status === 'proposed';
  const statusWord = m.status === 'proposed' ? 'Draft' : m.status === 'confirmed' ? 'Saved' : m.status === 'edited' ? 'Opened in form' : 'Discarded';
  return (
    <View style={{ alignSelf: 'flex-start', width: '92%', gap: 8 }}>
      <T accessibilityLabel="Finny says: Here is what I will do">{proposed ? 'Here’s what I’ll do:' : title}</T>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T v="bodyMedium" accessibilityRole="header">{title}</T>
          <View style={{ borderRadius: 10, borderWidth: 1, borderColor: ui.fieldBorder, paddingHorizontal: 8, paddingVertical: 2 }}><T v="small">{statusWord}</T></View>
        </View>
        {rows.map(([k, v]) => (
          <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 28 }}>
            <T v="small">{k}</T><T v="bodyMedium" style={{ flexShrink: 1, textAlign: 'right' }}>{v}</T>
          </View>
        ))}
        {proposed ? <T v="small">Nothing is saved until you confirm.</T> : null}
        {m.result ? <T v="bodyMedium" accessibilityLiveRegion="polite">{m.result}</T> : null}
        {m.error ? <T accessibilityRole="alert" style={{ color: colors.danger }}>{m.error}</T> : null}
      </Card>
      {proposed ? (
        <View style={{ gap: 8 }}>
          <Btn title="Confirm" onPress={() => onConfirm(m)} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {m.call.name !== 'delete_transaction' ? <View style={{ flex: 1 }}><Btn title="Edit" kind="secondary" onPress={() => onEdit(m)} /></View> : null}
            <View style={{ flex: 1 }}><Btn title="Discard" kind="secondary" onPress={() => onDiscard(m)} /></View>
          </View>
        </View>
      ) : m.undoId ? (
        <Btn title="Undo" kind="secondary" onPress={() => onUndo(m)} />
      ) : null}
    </View>
  );
}
