# i18n

Supported UI locales (ADR-017): `en` (fallback), `tr`, `de`, `es`, `fr`.

- **Text:** every user-visible string goes through `t(key, params)` (or `useT()` in components). No literals in JSX.
- **Keys:** dot paths, defined in `locales/<locale>/<namespace>.ts`. English keys are the source; `MessageKey` is type-checked from them.
- **Namespaces:** register a new namespace file in `messages.ts` for every locale.
- **Interpolation:** `{name}` placeholders. Never concatenate translated fragments.
- **Plurals:** a key with `one`/`other` (and other CLDR categories as needed) selected by `count` via `Intl.PluralRules`. `tr` has only `other`.
- **Fallback:** a key missing in a locale shows English. A key missing in English shows the key and warns once in dev.
- **Language setting:** per device. Default is the device language when supported, otherwise English. Store the choice in app_settings `ui_language`; `LocaleProvider` takes it as `initialLocale`.
- **Number and date formatting:** use the device locale (`getDeviceLocaleTag()`), not the UI locale, via `format.ts`.
- **Layout convention:** use `start`/`end` for every directional style (`marginStart`, `paddingEnd`, `textAlign: 'start'`, `borderStartWidth`), never `left`/`right`. RTL is not a supported locale, but this keeps layouts safe for future locales and for text expansion.
- **Long-text testing:** wrap a string in `pseudoLocalize()` to find truncation and overflow.
- **Literal check:** `npm run lint:i18n` flags literal text in `app/` and `src/ui/` `.tsx` files. Suppress a line with `// i18n-ignore` (same or previous line), or a file with `// i18n-ignore-file`.
- **Tests:** `npx jest src/i18n`. Completeness tests fail when a locale is missing an English key or has a key English lacks.
