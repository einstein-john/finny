import React, { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AppText, Button, Icon, Screen, SelectField, Sheet, SheetOptions, TextField, palette } from '../../components';
import { useServices } from '../../providers';
import type { FlowKind } from '../../../contracts/services';
import { colors } from '../../theme';
import { CATEGORY_COLORS, CATEGORY_ICONS, CATEGORY_ICON_LABELS, COLOR_NAMES, isIconName } from './categoryMeta';

const NONE = '__none__';

export function EditCategoryScreen() {
  const router = useRouter();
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
  const parentName = parents.find((p) => p.id === parentId)?.name ?? 'None (top level)';

  const save = () => {
    setFormError(null);
    const trimmed = name.trim();
    if (!trimmed) { setNameError('Enter a name for this category.'); return; }
    setNameError(undefined);
    try {
      if (existing) services.categories.update(existing.id, { name: trimmed, parentId: hasChildren ? null : parentId, icon, color });
      else services.categories.create({ name: trimmed, kind, parentId, icon, color });
      router.back();
    } catch {
      setFormError('Could not save the category. Check the details and try again.');
    }
  };

  const archive = () => {
    if (!existing) return;
    Alert.alert('Archive this category?', 'It is hidden from pickers. Its transactions keep their category.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Archive', style: 'destructive', onPress: () => { try { services.categories.archive(existing.id); router.back(); } catch { setFormError('Could not archive the category.'); } } },
    ]);
  };

  return (
    <Screen
      navTitle={editing ? 'Edit category' : 'New category'}
      onBack={() => router.back()}
      scroll
      footer={
        <>
          <Button label={editing ? 'Save' : 'Save category'} onPress={save} />
          {editing && !existing.isArchived ? <Button variant="secondary" label="Archive category" onPress={archive} /> : null}
        </>
      }
    >
      <TextField label="Name" value={name} onChangeText={setName} maxLength={60} error={nameError} autoCapitalize="words" placeholder="e.g. Eating out" />
      <SelectField label="Parent category" value={parentName} onPress={() => setSheet(true)} disabled={hasChildren} />
      {hasChildren ? <AppText variant="caption" tone="muted">This category has subcategories, so it stays at the top level.</AppText> : null}
      <SelectField label="Type" value={kind === 'income' ? 'Income' : 'Expense'} onPress={() => undefined} disabled />

      <View style={{ gap: 8 }}>
        <AppText variant="label">Icon</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CATEGORY_ICONS.map((n) => {
            const sel = n === icon;
            return (
              <Pressable
                key={n}
                onPress={() => setIcon(n)}
                accessibilityRole="button"
                accessibilityLabel={`Icon ${CATEGORY_ICON_LABELS[n]}`}
                accessibilityState={{ selected: sel }}
                style={{ width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: sel ? 2 : 1, borderColor: sel ? colors.primary : palette.fieldBorder, backgroundColor: sel ? palette.tint : '#FFFFFF' }}
              >
                <Icon name={n} size={22} />
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <AppText variant="label">Color</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {CATEGORY_COLORS.map((c) => {
            const sel = c === color;
            return (
              <Pressable
                key={c}
                onPress={() => setColor(c)}
                accessibilityRole="button"
                accessibilityLabel={`Color ${COLOR_NAMES[c]}`}
                accessibilityState={{ selected: sel }}
                hitSlop={4}
                style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c, alignItems: 'center', justifyContent: 'center', borderWidth: sel ? 3 : 2, borderColor: sel ? colors.ink : '#FFFFFF' }}
              >
                {sel ? <Icon name="check" size={18} color={c === '#F5B93B' ? colors.ink : '#FFFFFF'} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      <AppText variant="caption" tone="muted">Categories have one level of nesting. Archive a category to hide it without losing its transactions.</AppText>
      {formError ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite">{`Error: ${formError}`}</AppText> : null}

      <Sheet visible={sheet} title="Parent category" onClose={() => setSheet(false)}>
        <SheetOptions
          options={[{ value: NONE, label: 'None (top level)' }, ...parents.map((p) => ({ value: p.id, label: p.name }))]}
          selected={parentId ?? NONE}
          onSelect={(v) => { setParentId(v === NONE ? null : v); setSheet(false); }}
        />
      </Sheet>
    </Screen>
  );
}
