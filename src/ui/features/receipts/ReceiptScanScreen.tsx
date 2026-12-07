import React, { useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme';
import { useBaseData } from '../shared/base';
import { hasFeature, track } from '../shared/deps';
import { todayISO } from '../shared/format';
import { Btn, EmptyState, Glyph, Header, Page, T } from '../shared/ui';
import { getOcrEngine, startReceiptSession } from './session';

/** Design: ReceiptScan. Capture only; OCR runs on this device and nothing is uploaded. */
export function ReceiptScanScreen() {
  const router = useRouter();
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
      setError('Couldn’t take the photo. Try again, or choose one from your gallery.');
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
      setError('Couldn’t open your gallery.');
    }
  };

  const manual = () => { void process(null); };

  if (!hasFeature('receipt_scan')) {
    return (
      <Page>
        <Header title="Scan receipt" onBack={() => router.back()} />
        <EmptyState title="Scanning isn't available" body="Receipt scanning is turned off right now. You can still add the transaction by hand.">
          <Btn title="Add manually" onPress={() => router.replace('/transaction/new')} />
        </EmptyState>
      </Page>
    );
  }

  const granted = permission?.granted === true;
  const notice = needsDevBuild
    ? 'Reading text on this device needs a development build, which this version does not have yet. Take or pick a photo, then fill in the details yourself.'
    : null;

  if (!granted) {
    return (
      <Page>
        <Header title="Scan receipt" onBack={() => router.back()} />
        <EmptyState
          title="Camera access"
          body={permission && !permission.canAskAgain
            ? 'Camera access is turned off for Finny. Turn it on in Settings, or choose a photo from your gallery.'
            : 'Finny uses the camera to photograph receipts. Photos are read on this device and are not uploaded.'}
        >
          {permission && !permission.canAskAgain
            ? <Btn title="Open Settings" onPress={() => { void Linking.openSettings(); }} />
            : <Btn title="Allow camera" onPress={() => { void requestPermission(); }} />}
          <Btn title="Choose from gallery" kind="secondary" busy={busy} onPress={pick} />
          <Btn title="Enter manually" kind="secondary" onPress={manual} />
          {notice ? <T v="small" style={{ textAlign: 'center' }}>{notice}</T> : null}
          {error ? <T accessibilityRole="alert" style={{ color: colors.danger, textAlign: 'center' }}>{error}</T> : null}
        </EmptyState>
      </Page>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#0B1410' }}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} />
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 }}>
          <RoundButton label="Close" glyph={'✕'} onPress={() => router.back()} />
          <RoundButton label={torch ? 'Flash on' : 'Flash off'} glyph={torch ? '⚡' : '☆'} selected={torch} onPress={() => setTorch((t) => !t)} />
        </View>
        <View style={{ flex: 1, margin: 28, borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 16, opacity: 0.9 }} accessible={false} importantForAccessibility="no-hide-descendants" />
        <View style={{ paddingHorizontal: 20, gap: 12, alignItems: 'center' }}>
          <T style={{ color: '#FFFFFF', textAlign: 'center' }}>Hold steady. Finny reads it on this device.</T>
          {notice ? <T v="small" style={{ color: '#E2E8F0', textAlign: 'center' }}>{notice}</T> : null}
          {error ? <T accessibilityRole="alert" style={{ color: '#FCA5A5', textAlign: 'center' }}>{error}</T> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch' }}>
            <RoundButton label="Choose from gallery" glyph={'▤'} onPress={pick} />
            <Pressable
              accessibilityRole="button" accessibilityLabel="Take photo" accessibilityState={{ busy }} onPress={take} disabled={busy}
              style={{ width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}
            >
              <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: '#FFFFFF' }} />
            </Pressable>
            <RoundButton label="Enter manually" glyph={'✎'} onPress={manual} />
          </View>
          <T v="small" style={{ color: '#E2E8F0' }}>{busy ? 'Reading receipt…' : 'Choose from gallery · Enter manually'}</T>
        </View>
      </View>
    </View>
  );
}

function RoundButton({ label, glyph, onPress, selected }: { label: string; glyph: string; onPress: () => void; selected?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!selected }} onPress={onPress}
      style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}
    >
      <Glyph color="#FFFFFF">{glyph}</Glyph>
    </Pressable>
  );
}
