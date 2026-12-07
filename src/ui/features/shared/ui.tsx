import React, { ReactNode } from 'react';
import {
  Modal, Pressable, StyleProp, StyleSheet, Text, TextInput,
  TextInputProps, TextStyle, View, ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '../../../i18n/react';
import { fonts, hit, radius, useTheme, useThemedStyles, type ThemeColors } from '../../theme';
import { Button as SharedButton, Icon, KeyboardAvoider, KeyboardScrollView, useKeyboardVisible, type IconName } from '../../components';
import { footerBottomPadding, sheetBottomPadding } from '../../components/keyboard';

type Variant = 'h1' | 'h2' | 'label' | 'body' | 'bodyMedium' | 'small' | 'caption' | 'amount' | 'display';
const textVariants: Record<Variant, TextStyle> = {
  h1: { fontFamily: fonts.bodySemi, fontSize: 28, letterSpacing: -0.5 },
  h2: { fontFamily: fonts.bodySemi, fontSize: 20 },
  label: { fontFamily: fonts.bodySemi, fontSize: 13 },
  body: { fontFamily: fonts.body, fontSize: 15 },
  bodyMedium: { fontFamily: fonts.bodyMedium, fontSize: 15 },
  small: { fontFamily: fonts.body, fontSize: 13 },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 13 },
  amount: { fontFamily: fonts.bodySemi, fontSize: 15 },
  display: { fontFamily: fonts.display, fontSize: 40, letterSpacing: -0.8 },
};

/** Variants that default to the muted text colour instead of ink. */
const MUTED_VARIANTS: ReadonlySet<Variant> = new Set<Variant>(['label', 'small']);

export function T({ v = 'body', style, ...rest }: React.ComponentProps<typeof Text> & { v?: Variant }) {
  const { colors } = useTheme();
  return <Text {...rest} style={[{ color: MUTED_VARIANTS.has(v) ? colors.textMuted : colors.ink }, textVariants[v], style]} />;
}

/** Legacy text glyphs mapped to Lineicons names so existing call sites keep working; unmapped text is shown as-is. */
const GLYPH_ICONS: Record<string, IconName> = {
  '‹': 'back', '›': 'chevron', '+': 'plus', '✕': 'close', '✎': 'edit', '☰': 'transactions', '⌕': 'search',
  '➤': 'send', '⚡': 'flash', '☆': 'flash', '▤': 'gallery', '▣': 'receipt',
};

/** Icon for a legacy glyph character (decorative; always paired with a label for meaning). */
export function Glyph({ children, size = 22, color }: { children: string; size?: number; color?: string }) {
  const { colors } = useTheme();
  const tint = color ?? colors.ink;
  const name = GLYPH_ICONS[children];
  if (name) return <Icon name={name} size={size} color={tint} />;
  return (
    <Text accessible={false} importantForAccessibility="no" style={{ fontSize: size, color: tint, lineHeight: size + 4, textAlign: 'center' }}>
      {children}
    </Text>
  );
}

/**
 * Screen frame for the feature screens. Everything (header, body, pinned footer) lives inside one keyboard-avoiding
 * container, so a pinned `footer` rises above the keyboard. `safeBottom` adds the bottom safe-area inset under a
 * footer on pushed screens (tab screens already sit above the tab bar).
 */
export function Page({ children, scroll = false, footer, safeBottom = false }: { children: ReactNode; scroll?: boolean; footer?: ReactNode; safeBottom?: boolean }) {
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const { colors } = useTheme();
  return (
    <KeyboardAvoider style={{ backgroundColor: colors.bg, paddingTop: insets.top }}>
      {scroll ? (
        <KeyboardScrollView contentContainerStyle={{ paddingBottom: 24 }}>{children}</KeyboardScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
      {footer ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 10, paddingBottom: safeBottom ? footerBottomPadding({ insetBottom: insets.bottom, keyboardVisible }) : 8 }}>{footer}</View>
      ) : safeBottom && !keyboardVisible ? <View style={{ height: insets.bottom }} /> : null}
    </KeyboardAvoider>
  );
}

export function IconButton({ label, glyph, onPress, disabled }: { label: string; glyph: string; onPress: () => void; disabled?: boolean }) {
  const s = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled}
      style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: colors.chipBg }]}
    >
      <Glyph>{glyph}</Glyph>
    </Pressable>
  );
}

/** Top bar. Back arrow on the left (when onBack given), title, optional right-hand action. */
export function Header({ title, onBack, right, large }: { title: string; onBack?: () => void; right?: ReactNode; large?: boolean }) {
  const s = useThemedStyles(makeStyles);
  const t = useT();
  return (
    <View style={s.header}>
      {onBack ? <IconButton label={t('components.back')} glyph={'‹'} onPress={onBack} /> : null}
      <T accessibilityRole="header" v={large ? 'h1' : 'h2'} style={{ flex: 1, marginStart: onBack ? 4 : 0 }} numberOfLines={1}>{title}</T>
      {right}
    </View>
  );
}

/** Adapter over the shared Button (src/ui/components) keeping this feature's call sites short. */
export function Btn({
  title, onPress, kind = 'primary', disabled, busy, accessibilityLabel, icon,
}: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'dangerQuiet' | 'ghost';
  disabled?: boolean; busy?: boolean; accessibilityLabel?: string; icon?: string;
}) {
  const { colors } = useTheme();
  const fg = kind === 'primary' || kind === 'danger' ? colors.onPrimary : colors.ink;
  return (
    <SharedButton
      label={title} onPress={onPress} disabled={disabled} loading={busy} accessibilityLabel={accessibilityLabel}
      variant={kind}
      leading={icon ? <Glyph size={20} color={fg}>{icon}</Glyph> : undefined}
    />
  );
}

/** Pill chip / segmented option. Selected state is shown by fill AND a check mark, not colour alone. */
export function Chip({
  label, selected, onPress, accessibilityLabel,
}: { label: string; selected?: boolean; onPress: () => void; accessibilityLabel?: string }) {
  const s = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected }} onPress={onPress}
      style={[s.chip, selected ? { backgroundColor: colors.ink, borderColor: colors.ink } : null]}
    >
      <T v="bodyMedium" style={{ color: selected ? colors.surface : colors.ink }}>{selected ? `✓ ${label}` : label}</T>
    </Pressable>
  );
}

export function Segmented<K extends string>({
  options, value, onChange, label,
}: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void; label: string }) {
  const s = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={s.segmented}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }}
            accessibilityLabel={o.label} onPress={() => onChange(o.key)}
            style={[s.segment, on && { backgroundColor: colors.surface, borderColor: colors.ink, borderWidth: 1.5 }]}
          >
            <T v="bodyMedium" style={{ fontFamily: on ? fonts.bodySemi : fonts.bodyMedium }}>{on ? `✓ ${o.label}` : o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({
  label, error, hint, warn, ...input
}: { label: string; error?: string | null; hint?: string; warn?: string | null } & TextInputProps) {
  const t = useT();
  const s = useThemedStyles(makeStyles);
  const { colors, scheme } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <T v="label">{label}</T>
      <TextInput
        accessibilityLabel={label} placeholderTextColor={colors.textMuted} keyboardAppearance={scheme} {...input}
        style={[s.input, error ? { borderColor: colors.danger, borderWidth: 2 } : warn ? { borderColor: colors.warning, borderWidth: 2 } : null]}
      />
      {error ? (
        <T v="small" style={{ color: colors.danger }} accessibilityLiveRegion="polite">{t('shared.error.prefix', { message: error })}</T>
      ) : warn ? (
        <T v="small" style={{ color: colors.warning }}>{`\u26A0 ${warn}`}</T>
      ) : hint ? <T v="small">{hint}</T> : null}
    </View>
  );
}

/** Row that looks like a dropdown field; opens an option sheet. */
export function SelectField<V extends string>({
  label, valueLabel, options, onSelect, selected, placeholder,
}: {
  label: string; valueLabel: string | null; options: { value: V; label: string }[];
  onSelect: (v: V) => void; selected: V | null; placeholder?: string;
}) {
  const t = useT();
  const s = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const placeholderText = placeholder ?? t('shared.choose');
  const [open, setOpen] = React.useState(false);
  return (
    <View style={{ gap: 6 }}>
      <T v="label">{label}</T>
      <Pressable
        accessibilityRole="button" accessibilityLabel={t('shared.labelValue', { label, value: valueLabel ?? placeholderText })}
        onPress={() => setOpen(true)} style={[s.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}
      >
        <T style={{ fontSize: 16, color: valueLabel ? colors.ink : colors.textMuted }}>{valueLabel ?? placeholderText}</T>
        <Glyph size={16}>{'▾'}</Glyph>
      </Pressable>
      <OptionSheet
        visible={open} title={label} options={options} selected={selected}
        onClose={() => setOpen(false)} onSelect={(v) => { setOpen(false); onSelect(v); }}
      />
    </View>
  );
}

export function OptionSheet<V extends string>({
  visible, title, options, selected, onSelect, onClose,
}: {
  visible: boolean; title: string; options: { value: V; label: string }[]; selected: V | null;
  onSelect: (v: V) => void; onClose: () => void;
}) {
  const s = useThemedStyles(makeStyles);
  return (
    <BottomSheet visible={visible} title={title} onClose={onClose}>
      <KeyboardScrollView style={{ maxHeight: 360, flexShrink: 1 }}>
        {options.map((o) => (
          <Pressable
            key={o.value} accessibilityRole="button" accessibilityLabel={o.label}
            accessibilityState={{ selected: o.value === selected }} onPress={() => onSelect(o.value)}
            style={s.optionRow}
          >
            <T style={{ flex: 1, fontSize: 16 }}>{o.label}</T>
            {o.value === selected ? <Glyph size={18}>{'✓'}</Glyph> : null}
          </Pressable>
        ))}
      </KeyboardScrollView>
    </BottomSheet>
  );
}

export function BottomSheet({ visible, title, onClose, children, role = 'dialog' }: {
  visible: boolean; title: string; onClose: () => void; children: ReactNode; role?: 'dialog' | 'alertdialog';
}) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const s = useThemedStyles(makeStyles);
  const keyboardVisible = useKeyboardVisible();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} accessibilityViewIsModal statusBarTranslucent>
      {/* Keyboard avoidance must be INSIDE the Modal (its own window). Panel scrolls if the keyboard leaves little room. */}
      <KeyboardAvoider measureOffset={false} contentStyle={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel={t('components.close')} accessibilityRole="button" style={s.scrim} onPress={onClose} />
        <View accessibilityRole={role === 'alertdialog' ? 'alert' : undefined} style={[s.sheet, { maxHeight: '92%', paddingBottom: sheetBottomPadding(insets.bottom, keyboardVisible, 24) }]}>
          <View style={s.grabber} />
          <T accessibilityRole="header" v="h2" style={{ marginBottom: 8 }}>{title}</T>
          {children}
        </View>
      </KeyboardAvoider>
    </Modal>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const s = useThemedStyles(makeStyles);
  return <View style={[s.card, style]}>{children}</View>;
}

/** Progress bar. The accessible label carries the value so it is never colour alone. */
export function ProgressBar({ percent, label, over }: { percent: number; label: string; over?: boolean }) {
  const s = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <View
      accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: clamped }}
      style={s.track}
    >
      <View style={{ width: `${clamped}%`, height: '100%', borderRadius: 6, backgroundColor: over ? colors.danger : colors.primary }} />
    </View>
  );
}

export function EmptyState({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 }}>
      <T v="h2" accessibilityRole="header" style={{ textAlign: 'center' }}>{title}</T>
      <T style={{ textAlign: 'center', color: colors.textMuted }}>{body}</T>
      <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 8 }}>{children}</View>
    </View>
  );
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const t = useT();
  const s = useThemedStyles(makeStyles);
  return (
    <View accessibilityRole="alert" style={[s.card, { margin: 20, gap: 10 }]}>
      <T v="bodyMedium">{t('shared.error.loadTitle')}</T>
      <T v="small">{message}</T>
      {onRetry ? <Btn title={t('shared.tryAgain')} kind="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

/** Bottom snackbar with one action (used for Undo). Announced to screen readers. */
export function Snackbar({ message, actionLabel, onAction, onDismiss }: {
  message: string; actionLabel?: string; onAction?: () => void; onDismiss: () => void;
}) {
  const s = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  React.useEffect(() => {
    const timer = setTimeout(onDismiss, 6000);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);
  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={s.snack}>
      <T style={{ color: colors.onSnackbar, flex: 1 }}>{message}</T>
      {actionLabel ? (
        <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} onPress={onAction} style={{ minHeight: hit, minWidth: hit, justifyContent: 'center', paddingHorizontal: 8 }}>
          <T v="bodyMedium" style={{ color: colors.snackbarAction, fontFamily: fonts.bodySemi }}>{actionLabel}</T>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Skeleton({ height = 60 }: { height?: number }) {
  const { colors } = useTheme();
  return <View accessible={false} style={{ height, borderRadius: radius.md, backgroundColor: colors.chipBg, marginVertical: 4 }} />;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8, minHeight: 56 },
  iconBtn: { width: hit, height: hit, borderRadius: hit / 2, alignItems: 'center', justifyContent: 'center' },
  btn: {
    minHeight: 52, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 8, paddingHorizontal: 16,
  },
  chip: {
    minHeight: hit, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: colors.fieldBorder,
    backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6,
  },
  segmented: { flexDirection: 'row', backgroundColor: colors.chipBg, borderRadius: radius.md, padding: 4, gap: 4 },
  segment: { flex: 1, minHeight: 44, borderRadius: radius.sm + 2, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent' },
  input: {
    minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.fieldBorder, backgroundColor: colors.surface,
    paddingHorizontal: 16, fontSize: 16, color: colors.ink, fontFamily: fonts.body,
  },
  optionRow: { minHeight: hit + 4, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  scrim: { flex: 1, backgroundColor: colors.scrim },
  sheet: { backgroundColor: colors.surface, borderTopStartRadius: 24, borderTopEndRadius: 24, paddingHorizontal: 20, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 12 },
  card: { backgroundColor: colors.cardBg, borderRadius: radius.lg, padding: 16 },
  track: { height: 12, borderRadius: 6, backgroundColor: colors.chipBg, overflow: 'hidden' },
  snack: {
    position: 'absolute', start: 16, end: 16, bottom: 16, backgroundColor: colors.snackbar, borderRadius: radius.md,
    paddingStart: 16, paddingEnd: 4, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8,
  },
});
