import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard, Platform, ScrollView, TextInput, View,
  type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps, type StyleProp, type ViewStyle,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { KEYBOARD_AVOID_BEHAVIOR, keyboardVerticalOffset, scrollTargetToReveal } from './keyboard';

/** True while the on-screen keyboard is open. Used to drop the bottom safe-area inset above the keyboard. */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => setVisible(true));
    const hide = Keyboard.addListener(hideEvent, () => setVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return visible;
}

export interface KeyboardAvoiderProps {
  children: React.ReactNode;
  /** Outer container (background, padding). Defaults to flex: 1. */
  style?: StyleProp<ViewStyle>;
  /** The padded inner container. Defaults to flex: 1 (a sheet passes justifyContent: 'flex-end'). */
  contentStyle?: StyleProp<ViewStyle>;
  /**
   * Measure the container's window-space top and use it as keyboardVerticalOffset (header / offline banner above it).
   * Turn off inside a Modal, which always starts at the window origin (and animates in, which would skew the measure).
   */
  measureOffset?: boolean;
  enabled?: boolean;
}

/**
 * The ONE keyboard-avoiding container. Uses react-native-keyboard-controller's KeyboardAvoidingView with behavior
 * 'padding' on BOTH platforms: Android is edge-to-edge in SDK 58, so the window does not resize, and React Native's
 * own component is unreliable there (notably inside Modals). Needs <KeyboardProvider> at the root.
 * Inside a Modal it must be rendered INSIDE the Modal (a Modal is a separate window).
 */
export function KeyboardAvoider({ children, style, contentStyle, measureOffset = true, enabled = true }: KeyboardAvoiderProps) {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const [offset, setOffset] = useState(0);
  const measure = useCallback((_e?: LayoutChangeEvent) => {
    if (!measureOffset) return;
    ref.current?.measureInWindow((_x, y) => {
      const next = keyboardVerticalOffset(y);
      setOffset((prev) => (prev === next ? prev : next));
    });
  }, [measureOffset]);
  return (
    <View ref={ref} collapsable={false} style={[{ flex: 1 }, style]} onLayout={measure}>
      <KeyboardAvoidingView
        style={contentStyle ?? { flex: 1 }}
        behavior={KEYBOARD_AVOID_BEHAVIOR}
        keyboardVerticalOffset={measureOffset ? offset : 0}
        enabled={enabled}
      >
        {children}
      </KeyboardAvoidingView>
    </View>
  );
}

/**
 * ScrollView for forms: taps on buttons work while a field is focused, dragging dismisses the keyboard, iOS adjusts
 * insets itself, and when the keyboard opens the focused input is scrolled fully into view (Android does not do this
 * reliably once the viewport shrinks under an edge-to-edge window).
 */
export function KeyboardScrollView({ onScroll, onLayout, ...props }: ScrollViewProps) {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const viewHeight = useRef(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reveal = () => {
      const input = TextInput.State.currentlyFocusedInput();
      const scroller = ref.current;
      const inner = scroller?.getInnerViewRef();
      if (!input || !scroller || !inner) return;
      // measureLayout against the content view fails (error callback) when the input is not inside THIS scroller, e.g. a chat bar.
      input.measureLayout(inner, (_x, y, _w, h) => {
        const target = scrollTargetToReveal({ contentY: y, height: h, scrollY: scrollY.current, viewHeight: viewHeight.current });
        if (target !== null) scroller.scrollTo({ y: target, animated: true });
      }, () => undefined);
    };
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      // Let KeyboardAvoidingView re-lay out the (now shorter) viewport first.
      if (timer) clearTimeout(timer);
      timer = setTimeout(reveal, 120);
    });
    return () => { sub.remove(); if (timer) clearTimeout(timer); };
  }, []);

  return (
    <ScrollView
      ref={ref}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      scrollEventThrottle={16}
      {...props}
      onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => { scrollY.current = e.nativeEvent.contentOffset.y; onScroll?.(e); }}
      onLayout={(e: LayoutChangeEvent) => { viewHeight.current = e.nativeEvent.layout.height; onLayout?.(e); }}
    />
  );
}
