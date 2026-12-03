# PACO Money

PACO Money is a personal, local-first finance app for Android. It tracks bank balances, credit-card debt, budgets, transactions, historical reports, and future cash flow from a phone.

Finance records stay on the device. Bank notifications matching an approved automatic rule go directly to transaction history. Other supported notifications go to the review queue. Keep real exports, spreadsheets, and personal backups out of the repository.

## Privacy Model

- The app shell is static HTML, CSS, and JavaScript, bundled inside the Android APK.
- Personal records are stored locally in the app's WebView using IndexedDB.
- Captured notification suggestions stay in the Android app's local storage until reviewed or dismissed.
- JSON and CSV exports are manual backups that should stay private.
- Real finance files are ignored by git through `.gitignore`.
- If sensitive files were ever pushed, remove them from git history before treating the repository as clean.

## Stack

- TypeScript
- React
- Vite static build
- Recharts for charts
- IndexedDB through a repository layer in `src/persistence.ts`
- Vitest for logic and persistence tests
- PWA support through `vite-plugin-pwa`
- GitHub Pages build support for an optional browser version
- SQLite schema draft in `database/schema.sql` for a possible future desktop route

## App Structure

The main navigation is intentionally simple:

- Past (left-arrow navigation)
  - Historical reports
  - Month, bimester, trimester, quarter, semester, and year filters
  - Flow totals, category charts, and period transactions
- Current Month (down-arrow navigation)
  - Overview dashboard
  - Bank balance, debt, net position, budget pressure, current-month movement, and health status
  - Monthly category budgets and progress
  - Transaction register using the six columns:
    - `fecha`
    - `gasto/ingreso/Ahorro`
    - `Categoria`
    - `Subcategoria`
    - `descripcion`
    - `monto`
- Future (right-arrow navigation)
  - Recurring expected income, expenses, and savings
  - Debt monthly payments
  - Projected end balance
- Settings (Pacolin)
  - Bank balances
  - Debts
  - Backup/import/export
  - Health checks
  - Android install/status and Lulo notification-capture checks

## Data Safety

Use `Settings > Backup > Download JSON` regularly, especially before clearing browser data, changing phones, or reinstalling the app from the home screen.

CSV imports append records and skip duplicates. JSON restore replaces the local state with the selected backup.

Ignored private file patterns include:

- `*.csv`
- `*.xlsx`
- `*.xls`
- `money-manager-backup-*.json`
- `finance-backup-*.json`
- `backup-*.json`

## Commands

```powershell
pnpm install
pnpm test
pnpm run build:web
```

## Android APK (local-only)

PACO Money is bundled as a Capacitor Android app. The APK contains the built
web app, so normal use does not need GitHub Pages, a backend, an API key, or an
internet connection. The Android app uses its own device-local storage.

### Before moving from GitHub Pages

The installed APK cannot read the finance records stored by the GitHub Pages
browser app. Before installing it on your phone:

1. In the GitHub Pages app, use **Settings → Backup → Download JSON**.
2. Install the APK.
3. In the APK, use **Settings → Backup → Restore JSON**.
4. Verify your balances, debts, transactions, budgets, and categories before
   relying on the APK.

Keep JSON backups somewhere you control. Local-only data can be lost if the
phone is reset, the app is uninstalled, or the device is lost.

Android backup is left enabled by default (`android:allowBackup="true"`) so the
device owner can choose to use Android’s backup facilities. For stricter
phone-only storage, set it to `false` in `android/app/src/main/AndroidManifest.xml`;
doing so makes your manual JSON backup the only recovery path.

### Android development

Install Android Studio and its Android SDK, then connect an Android phone with
USB debugging enabled. The native project is committed in `android/`; do not
commit `android/local.properties`, signing keys, APKs, AABs, or personal
backups.

```powershell
# Always use this command before building an APK. It creates Android-safe
# relative asset URLs, then copies the assets into the native project.
pnpm run android:sync

# Regenerate launcher and splash artwork from resources/
pnpm run android:assets

# Open the native project in Android Studio
pnpm run android:open

# Or build, sync, and run on a connected phone/emulator
pnpm run android:run

# Build an unsigned debug APK after syncing (Windows)
cd android
.\gradlew.bat assembleDebug
```

In Android Studio, use **Run** for development. For a personal install, use
**Build → Generate Signed Bundle / APK → APK** and keep the generated signing
key backed up securely; the same key is required to install future updates over
an existing installation.

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.
For a release APK, use Android Studio's signing wizard above instead of committing
keys or passwords to this repository.

The Android launcher and splash screens are generated from `resources/icon.png`
and `resources/splash.png`. Pacolin's in-app settings image is
`public/pacolin.png`.

The Android build disables the web PWA service worker because assets are bundled
inside the APK. The GitHub Pages build remains available through `pnpm run
build:web` until you decide to retire it.

### Voice input on Android

The browser build uses the Web Speech API. The Android build uses the native
Capacitor speech-recognition adapter and asks for microphone permission only
when voice entry starts. It prefers on-device recognition when the phone and
Spanish (`es-CO`) support it, then falls back to the Android recognizer. The
same structured transaction parser and Keep / Re-do review remain in use.

Preview locally:

```powershell
pnpm preview --host 127.0.0.1 --port 4173
```

The GitHub Pages preview path is:

```text
http://127.0.0.1:4173/LukManage/
```

### Lulo notification capture on Android

The installed Android app can place a small, local review queue in **Current
Month → Transactions**. Approved automatic rules can write matching transactions
directly to the register.

To enable it, open **Settings → Install → Lulo notification capture**, select
**Allow notification access**, and enable PACO Money in Android Settings. The
listener keeps only notifications from the official Lulo Android package
(`co.com.lulobank.production`) whose content matches one of these approved
transaction patterns:

- `Envío con Bre-B exitoso` → suggested `Gasto`
- `Recibiste plata por Bre-B` → suggested `Ingreso`
- `Compra realizada` together with `tarjeta de crédito` → suggested `Gasto`
  (a purchase on the configured card is prefilled with category `TC`)

For every item, PACO Money extracts only the amount and uses Android's
notification timestamp. Category, subcategory, and description remain blank
until you enter them in the review queue, except credit-card purchases whose
notification matches the card ending configured in `VITE_LULO_CARD_ENDING` in
the local `.env.local` build file. Leave it unset to review unmatched purchases
with a blank category. Credit-card purchases are linked to the one configured credit card
without forcing a description or deducting the bank balance a second time.

### Approved automatic rules

PACO Money posts these Lulo notifications using the notification amount and date.

- Credit-card purchase containing `UBER` → `Gasto` → `TC` → `Transporte`, with description `UBER`.
- Credit-card purchase containing `Amazon` → `Gasto` → `TC` → `Personal`, with description `Amazon`.
- Credit-card purchase containing `Spotify` → `Gasto` → `TC` → `Personal`, with description `Suscripcion`.
- `Envío con Bre-B exitoso` → `Gasto` → `Personal` → `Efectivo`, with description `Breb`.
  This expense counts against the `Personal` budget for the transaction month.
- `Recibiste plata por Bre-B` → `Ingreso` → `Personal` → `Efectivo`, with description `Breb`.

PACO Money tracks native notification IDs to avoid reposting the same notification.

### Personal Budget Coach

Open **Current Month → Budgets → Personal Budget Coach** for an offline budget
summary. **Get recommendations** sends the facts shown in that summary to
an authenticated coach endpoint and displays its findings and actions in the app.
Transaction descriptions are excluded unless explicitly selected.

The coach server is a standalone Node service. Run `pnpm test:coach` for
the API contract tests. For local testing, set `COACH_SAMPLE_MODE=1` and
`COACH_ACCESS_CODE` to a test-only code of at least 24 characters, then run
`pnpm coach:serve`. The server listens on port 8787 by default.

For a hosted deployment, run `node server/coach.mjs` with Node 22 or newer,
`COACH_HOST=0.0.0.0`, and the host-provided `PORT`. Use `/health` as the
host health check. Set `COACH_ACCESS_CODE` to a randomly generated code and
`OPENAI_API_KEY` in the host's secret settings. Leave sample mode off. The
Android app uses `https://localhost` as its origin. Add trusted browser
origins explicitly with `COACH_ORIGINS` only if also using the browser app.
Use an HTTPS URL ending in `/coach` and enter the coach access code in the
app. Set `VITE_BUDGET_COACH_URL` at build time to prefill the public endpoint
if desired. Never place API keys or access codes in Vite build variables.

For Render, connect the repository and choose the root `render.yaml` Blueprint.
Enter `OPENAI_API_KEY` in Render when prompted. Render generates a separate
`COACH_ACCESS_CODE`. Enter that code and the service's HTTPS URL ending in
`/coach` in the Android app's **Coach connection** settings.

When a reviewed, imported, or manually entered transaction uses a new category,
PACO Money registers that category automatically for reports and budgets. There
is no separate category-maintenance screen.

Lulo promotions, balance reminders, login messages, and every notification
that does not exactly match those conditions are discarded by the Android
listener. Captured notifications stay on the phone in the app's local storage;
no bank credential, API key, or server is involved.

## Quality checks

The project uses Vitest for finance and persistence logic. Before sharing a new
Android build, run:

```powershell
pnpm test
pnpm run android:sync
cd android
.\gradlew.bat lintDebug testDebugUnitTest assembleDebug
```

Only notifications matching an approved automatic rule can post directly to the register.
