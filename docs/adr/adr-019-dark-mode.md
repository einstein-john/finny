# ADR-019: Dark mode

Status: Proposed. Not in the Project ADR set (`docs/adr` digests the Project ADRs; this one is new, like `mvp-0001`).

## Decision
1. **Tokens, not constants.** `src/ui/theme/tokens.ts` defines one `ThemeColors` shape with a `lightColors` (the original design values, unchanged) and a `darkColors` (near-black green-tinted neutrals, lightened greens and status colours). It is the only file in `app/` and `src/ui/` allowed to hold colour literals.
2. **Provider + hook.** `ThemeProvider` / `useTheme()` return `{ colors, scheme, preference, setPreference }`. `resolveScheme(preference, system)` is pure. Themed `StyleSheet`s use `useThemedStyles(factory)`; the static `colors` / `palette` exports are gone, so nothing can stay light-only by accident.
3. **User override.** Preference is `system` (default) | `light` | `dark`, stored locally in app_settings `ui_theme`, exactly like `ui_language` (ADR-015 preference sync is not built; see implementation-status). The choice also calls `Appearance.setColorScheme` so native chrome (alerts, keyboard, pickers) agrees with the app. Settings has an Appearance row.
4. **WCAG gate.** `contrast.test.ts` enumerates every text/background pair the UI draws and checks 4.5:1 (3:1 for control boundaries, icons, bars) in both themes. `themeLiterals.test.ts` fails on any hex or `rgb(a)` literal in `app/` or `src/ui/` outside the documented exceptions.
5. **System chrome.** `userInterfaceStyle: automatic`; `StatusBar` follows the resolved scheme; a React Navigation theme is built from the tokens; the root view and stack `contentStyle` use `bg`.

## Fixed in both schemes (by design)
Brand-green areas (welcome, lock, loading, logo), the receipt camera overlay, and the six stored category colours (data, not theme; swatches get a themed ring). Their text colours are `brandColors` tokens checked in the same test.

## Trade-offs
- Every component calls `useTheme()` (context read) instead of importing constants: a small re-render cost on scheme change only, in exchange for correctness.
- The preference is per device and not in backups or sync (a theme is a device choice). Adding it to `BACKUP_SETTING_KEYS` later is additive.
- Android: `userInterfaceStyle` needs `expo-system-ui` for the native flag; it is not installed, so prebuild warns. The app still themes itself (RN `Appearance` and our own root background). Installing it is a native change, left as a decision.
- Dark values were chosen by calculation, not tuned on devices.
