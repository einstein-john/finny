import React, { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useT } from '../../../i18n/react';
import { ActionRow, AppText, Button, Icon, Screen, SelectField, Sheet, SheetOptions, TextField } from '../../components';
import { useServices } from '../../providers';
import type { FlowKind } from '../../../contracts/services';
import { brandColors, useTheme } from '../../theme';
import { CATEGORY_COLORS, CATEGORY_ICONS, CATEGORY_ICON_LABELS, COLOR_NAMES, isIconName } from './categoryMeta';

const NONE = '__none__';

export function EditCategoryScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const services = useServices();
  const params = useLocalSearchParams<{ id?: string; kind?: string }>();
  const all = services.categories.list({ includeArchived: true });
  const existing = params.id ? all.find((c) => c.id === params.id) : undefined;
  const editing = !!existing;
  const kind: FlowKind = existing?.kind ?? (params.kind === 'income' ? 'income' : 'expense');

  const [name, setName] = useState(existing?.name ?? '');
  const [parentId, setParentId] = useState<string | null>(existing?.parentId ?? null);
  const [icon, setIcon] = useState<string>(existing && isIconName(existing.icon) ? existing.icon : CATEGORY_ICONS[0]);
  const [color, setColor] = useState<string>(existing?.color ?? CATEGORY_COLORS[0]);
  const [sheet, setSheet] = useState(false);
  const [nameError, setNameError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);

  // One level of nesting: only top-level categories of the same kind can be parents, and a category that has children stays top-level.
  const hasChildren = !!existing && all.some((c) => c.parentId === existing.id && !c.isArchived);
  const parents = all.filter((c) => c.kind === kind && !c.isArchived && !c.parentId && c.id !== existing?.id);
  const parentName = parents.find((p) => p.id === parentId)?.name ?? t('categories.form.parentNone');

  const save = () => {
    setFormError(null);
    const trimmed = name.trim();
    if (!trimmed) { setNameError(t('categories.form.nameError')); return; }
    setNameError(undefined);
    try {
      if (existing) services.categories.update(existing.id, { name: trimmed, parentId: hasChildren ? null : parentId, icon, color });
      else services.categories.create({ name: trimmed, kind, parentId, icon, color });
      router.back();
    } catch {
      setFormError(t('categories.form.saveError'));
    }
  };

  const archive = () => {
    if (!existing) return;
    Alert.alert(t('categories.form.archiveConfirm.title'), t('categories.form.archiveConfirm.body'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('shared.archive'), style: 'destructive', onPress: () => { try { services.categories.archive(existing.id); router.back(); } catch { setFormError(t('categories.form.archiveError')); } } },
    ]);
  };

  return (
    <Screen
      navTitle={editing ? t('categories.edit') : t('categories.new')}
      onBack={() => router.back()}
      scroll
      footer={
        <>
          {editing && !existing.isArchived ? (
            <ActionRow primary={{ label: editing ? t('save') : t('categories.form.saveNew'), onPress: save }} secondary={{ label: t('categories.form.archive'), onPress: archive }} />
          ) : <Button label={editing ? t('save') : t('categories.form.saveNew')} onPress={save} />}
        </>
      }
    >
      <TextField label={t('shared.field.name')} value={name} onChangeText={setName} maxLength={60} error={nameError} autoCapitalize="words" placeholder={t('categories.form.namePlaceholder')} />
      <SelectField label={t('categories.form.parent')} value={parentName} onPress={() => setSheet(true)} disabled={hasChildren} />
      {hasChildren ? <AppText variant="caption" tone="muted">{t('categories.form.hasChildren')}</AppText> : null}
      <SelectField label={t('shared.field.type')} value={kind === 'income' ? t('shared.kind.income') : t('shared.kind.expense')} onPress={() => undefined} disabled />

      <View style={{ gap: 8 }}>
        <AppText variant="label">{t('categories.form.icon')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CATEGORY_ICONS.map((n) => {
            const sel = n === icon;
            return (
              <Pressable
                key={n}
                onPress={() => setIcon(n)}
                accessibilityRole="button"
                accessibilityLabel={t('categories.form.iconA11y', { name: t(CATEGORY_ICON_LABELS[n]) })}
                accessibilityState={{ selected: sel }}
                style={{ width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: sel ? 2 : 1, borderColor: sel ? colors.primary : colors.fieldBorder, backgroundColor: sel ? colors.tint : colors.surface }}
              >
                <Icon name={n} size={22} />
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <AppText variant="label">{t('categories.form.color')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {CATEGORY_COLORS.map((c) => {
            const sel = c === color;
            return (
              <Pressable
                key={c}
                onPress={() => setColor(c)}
                accessibilityRole="button"
                accessibilityLabel={t('categories.form.colorA11y', { name: t(COLOR_NAMES[c]) })}
                accessibilityState={{ selected: sel }}
                hitSlop={4}
                style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c, alignItems: 'center', justifyContent: 'center', borderWidth: sel ? 3 : 2, borderColor: sel ? colors.ink : colors.swatchRing }}
              >
                {sel ? <Icon name="check" size={18} color={c === brandColors.accent ? colors.onAccent : colors.onDark} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      <AppText variant="caption" tone="muted">{t('categories.form.note')}</AppText>
      {formError ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite">{t('shared.error.prefix', { message: formError })}</AppText> : null}

      <Sheet visible={sheet} title={t('categories.form.parent')} onClose={() => setSheet(false)}>
        <SheetOptions
          options={[{ value: NONE, label: t('categories.form.parentNone') }, ...parents.map((p) => ({ value: p.id, label: p.name }))]}
          selected={parentId ?? NONE}
          onSelect={(v) => { setParentId(v === NONE ? null : v); setSheet(false); }}
        />
      </Sheet>
    </Screen>
  );
}
