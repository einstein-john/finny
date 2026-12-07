import React, { useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '../../../i18n/react';
import { useTheme } from '../../theme';
import { useBaseData } from '../shared/base';
import { hasFeature, track } from '../shared/deps';
import { todayISO } from '../shared/format';
import { ActionRow } from '../../components';
import { Btn, EmptyState, Glyph, Header, Page, T } from '../shared/ui';
import { getOcrEngine, startReceiptSession } from './session';

/** Design: ReceiptScan. Capture only; OCR runs on this device and nothing is uploaded. */
export function ReceiptScanScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const t = useT();
  const insets = useSafeAreaInsets();
  const baseQ = useBaseData();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currency = baseQ.data?.currency ?? 'USD';
  const needsDevBuild = getOcrEngine().id === 'stub';

  const process = async (uri: string | null) => {
    setBusy(true);
    track('receipt_scan_started');
    await startReceiptSession(uri, currency, todayISO());
    setBusy(false);
    router.replace('/receipt/review');
  };

  const take = async () => {
    if (busy) return;
    setError(null);
    try {
      const pic = await camera.current?.takePictureAsync({ quality: 0.7 });
      await process(pic?.uri ?? null);
    } catch {
      setBusy(false);
      setError(t('receipts.scan.error.photo'));
    }
  };

  const pick = async () => {
    if (busy) return;
    setError(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (!res.canceled && res.assets[0]) await process(res.assets[0].uri);
    } catch {
      setBusy(false);
      setError(t('receipts.scan.error.gallery'));
    }
  };

  const manual = () => { void process(null); };

  if (!hasFeature('receipt_scan')) {
    return (
      <Page>
        <Header title={t('receipts.scan.title')} onBack={() => router.back()} />
        <EmptyState title={t('receipts.scan.unavailable.title')} body={t('receipts.scan.unavailable.body')}>
          <Btn title={t('receipts.review.manual')} onPress={() => router.replace('/transaction/new')} />
        </EmptyState>
      </Page>
    );
  }

  const granted = permission?.granted === true;
  const notice = needsDevBuild
    ? t('receipts.scan.devBuildNotice')
    : null;

  if (!granted) {
    return (
      <Page>
        <Header title={t('receipts.scan.title')} onBack={() => router.back()} />
        <EmptyState
          title={t('receipts.scan.camera.title')}
          body={permission && !permission.canAskAgain
            ? t('receipts.scan.camera.denied')
            : t('receipts.scan.camera.ask')}
        >
          {permission && !permission.canAskAgain
            ? <Btn title={t('receipts.scan.openSettings')} onPress={() => { void Linking.openSettings(); }} />
            : <Btn title={t('receipts.scan.allowCamera')} onPress={() => { void requestPermission(); }} />}
          <ActionRow
            balanced
            primary={{ label: t('receipts.scan.gallery'), variant: 'secondary', loading: busy, onPress: pick }}
            secondary={{ label: t('receipts.scan.manual'), variant: 'secondary', onPress: manual }}
          />
          {notice ? <T v="small" style={{ textAlign: 'center' }}>{notice}</T> : null}
          {error ? <T accessibilityRole="alert" style={{ color: colors.danger, textAlign: 'center' }}>{error}</T> : null}
        </EmptyState>
      </Page>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.cameraBg }}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} />
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 }}>
          <RoundButton label={t('receipts.scan.close')} glyph={'✕'} onPress={() => router.back()} />
          <RoundButton label={torch ? t('receipts.scan.flashOn') : t('receipts.scan.flashOff')} glyph={torch ? '⚡' : '☆'} selected={torch} onPress={() => setTorch((on) => !on)} />
        </View>
        <View style={{ flex: 1, margin: 28, borderWidth: 3, borderColor: colors.onDark, borderRadius: 16, opacity: 0.9 }} accessible={false} importantForAccessibility="no-hide-descendants" />
        <View style={{ paddingHorizontal: 20, gap: 12, alignItems: 'center' }}>
          <T style={{ color: colors.onDark, textAlign: 'center' }}>{t('receipts.scan.hint')}</T>
          {notice ? <T v="small" style={{ color: colors.cameraText, textAlign: 'center' }}>{notice}</T> : null}
          {error ? <T accessibilityRole="alert" style={{ color: colors.cameraError, textAlign: 'center' }}>{error}</T> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch' }}>
            <RoundButton label={t('receipts.scan.gallery')} glyph={'▤'} onPress={pick} />
            <Pressable
              accessibilityRole="button" accessibilityLabel={t('receipts.scan.takePhoto')} accessibilityState={{ busy }} onPress={take} disabled={busy}
              style={{ width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: colors.onDark, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}
            >
              <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: colors.onDark }} />
            </Pressable>
            <RoundButton label={t('receipts.scan.manual')} glyph={'✎'} onPress={manual} />
          </View>
          <T v="small" style={{ color: colors.cameraText }}>{busy ? t('receipts.scan.reading') : t('receipts.scan.footer')}</T>
        </View>
      </View>
    </View>
  );
}

function RoundButton({ label, glyph, onPress, selected }: { label: string; glyph: string; onPress: () => void; selected?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!selected }} onPress={onPress}
      style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: selected ? colors.brandGreen : colors.cameraControl, alignItems: 'center', justifyContent: 'center' }}
    >
      <Glyph color={colors.onDark}>{glyph}</Glyph>
    </Pressable>
  );
}
