# MyGarden Roadmap

## 1. Context & Current Architecture

**MyGarden** started as a modification of the single-file `localserver` balcony report (with Google Sheets + Apps Script sync) and evolved into a standalone, zero-backend, offline-first Progressive Web App (PWA) for GitHub Pages and Android/desktop browsers.

Today, the codebase totals **~4,964 lines** across vanilla ES modules, static HTML/CSS, and a manual Service Worker:

- `index.html` (452 lines): monolithic single-page document stacking all dashboard sections (`today`, `obsSection`, `calSection`, `whSection`, `rodSection`, `fzSection`, `nav.bar`, and `main.list`) plus four `<dialog>` modals.
- `js/main.js` (2,236 lines): imperative DOM manipulation, HTML string interpolation, and event delegation.
- `js/state.js` (436 lines): `schemaVersion: 1` data model, normalization, last-write-wins (LWW) `mergeStates`, and legacy `balcony-garden-history` JSON import/export.
- `js/climate.js` (253 lines) & `js/weather.js` (136 lines): solar elevation & direct-sun window calculations, hemisphere-aware seasons, seasonal temperature curve interpolation, indoor `HOME_F = 1.5` watering adjustment, feeding schedule state, and Open-Meteo hourly drying factors (`weatherFactors`).
- `js/idb.js` (128 lines), `js/photos.js` (145 lines), `js/zip.js` (241 lines), `js/migrate.js` (264 lines), `js/ui-helpers.js` (118 lines): `IndexedDB` (`mygarden_db` with `kv` and `photos` stores), `<canvas>` JPEG compression (`<= 1280px`, EXIF/GPS-stripped), `.zip` backup/restore via Web Share API / download, and migration helpers.
- `styles/main.css` (480 lines), `sw.js` (75 lines), `data/world-map.json`, `manifest.webmanifest`.

### Non-Negotiable Invariants

Every phase below must preserve these core properties:

1. **100% Offline-First & Zero Required Backend**: Core care tracking, watering/feeding, observations, photos, and backups work reliably on a balcony with no network connection and no mandatory server infrastructure.
2. **Zero Personal Data in Git**: The repository stores only application code, UI assets, and generic botanical/geographic reference data—never personal gardens, coordinates, or user photos.
3. **GitHub Pages Subpath Compatibility**: All asset, manifest, and Service Worker paths remain relative (`./`) so deployment to `https://<user>.github.io/<repo>/` works out of the box.
4. **Lossless Forward Migration**: Existing `IndexedDB` (`mygarden_db`) records, `schemaVersion: 1` `garden.json` exports, and `mygarden-backup-*.zip` archives migrate forward cleanly without data loss. Legacy `localserver` (`balcony-garden-history`) compatibility is dropped in v2.
5. **Preserve Proven Domain Logic**: Keep the existing mathematical climate/watering engine (`js/climate.js`), Open-Meteo drying adjustments (`js/weather.js`), and `data/world-map.json` origin visualization intact and well-tested.

---

## 2. Roadmap Overview & Sequencing

The five directions have clear technical dependencies. Instead of porting the old ~2,236-line printable-report UI (`js/main.js` + `index.html`) into TypeScript only to discard it, the recommended path is to start a **fresh Preact + Vite + TypeScript app** (on a parallel branch such as `v2-preact` so the live v1 PWA on `master` remains unaffected until cutover):

- Port **only** the ~1,720 lines of pure, DOM-free domain and storage modules (`state.js`, `climate.js`, `weather.js`, `idb.js`, `photos.js`, `zip.js`, `migrate.js`, `ui-helpers.js`) into `src/core/*.ts` with Vitest coverage.
- Require a **UI Mock Approval Gate** before implementing the new Preact views, so layout, navigation, and density are validated upfront.
- Build the structured botanical species model before deterministic development tracking and Gemini integration so both features rest on verified ground truth.

```mermaid
flowchart LR
  P1["Phase 1: Fresh Preact + Vite + TS Core"] --> GATE{"UI Mock Approval Gate"}
  GATE --> P2["Phase 2: Design-Approved Preact App UI"]
  P1 --> P3["Phase 3: Botanical Database"]
  P2 --> P4["Phase 4: Development & Health Timeline"]
  P3 --> P4
  P3 --> P5["Phase 5: Safety-First Gemini Integration"]
  P4 --> P5
```

| Phase | Focus | Primary Outcome |
| :--- | :--- | :--- |
| **Phase 1** | Fresh Preact + Vite + TS Scaffold & Tested Domain Core | Clean Preact + Vite + Workbox PWA scaffold, strict `src/core/*.ts` modules ported without old UI debt, Zod validation, Vitest backup/climate suite |
| **Phase 2** | Design-Approved App UI in Preact | Multi-view mobile-first PWA (Today, Garden, Journal, Insights) with dedicated Plant Detail pages, built after UI mock sign-off |
| **Phase 3** | Botanical Database (Species vs. Specimen) | Reusable `BotanicalSpecies` catalog with offline autocomplete, hemisphere-aware phenology, and authoritative API lookup |
| **Phase 4** | Plant Development Timeline & Deterministic Health Tracking | Offline-first observation arcs, structured symptoms, photo comparisons, and rule-based care alerts |
| **Phase 5** | Safety-First Gemini Integration | BYOK Gemini integration (Flash initially with configurable model upgrade to Pro), grounded development narratives & differential diagnosis with strict anti-hallucination guardrails |

---

## 3. Detailed Phase Breakdown

### Phase 1 — Fresh Preact + Vite + TS Scaffold & Tested Domain Core

**Goals**
Start a clean Preact + Vite + TypeScript application without wasting effort porting the legacy `index.html` / `js/main.js` report UI, while preserving 100% of the proven storage, backup, and climate domain logic behind strict types and automated tests.

**Deliverables**
- **Fresh Preact + Vite + TypeScript Scaffold**:
  - Initialize `package.json`, **Vite** (`base: './'` for GitHub Pages), **Preact** (`@preact/preset-vite` + `preact/signals` or clean component state), and **TypeScript** (`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`).
  - **Do not port `js/main.js` (2,236 lines) or `index.html` report markup**—build only minimal placeholder/harness views if needed while validating the domain core.
  - Develop on a parallel branch (e.g., `v2-preact`) so the existing v1 PWA on `master` continues working undisturbed until Phase 2 reaches parity.
  - Add **Zod** (or Valibot) schemas for runtime validation at every untrusted boundary: `IndexedDB` load, `.zip` and `.json` imports, Open-Meteo API responses, and future Gemini JSON outputs.
  - Replace the hand-maintained `APP_SHELL` array in `sw.js` with `vite-plugin-pwa` (Workbox precaching + offline fallback).
- **Domain Module Migration (`src/core/`)**:
  - Port *only* the pure/storage modules: `state.ts`, `climate.ts`, `weather.ts`, `idb.ts`, `photos.ts`, `zip.ts`, `backup.ts`, and `ui-helpers.ts` (dropping legacy `balcony-garden-history` import/export).
  - Keep `schemaVersion: 1` compatibility during the initial TS cutover so production user data and `.zip` backups load seamlessly.
- **Testing & CI/CD**:
  - Set up **Vitest** unit tests covering `climate.ts` (solar math, `kSeason`, `nextWin`, `weatherFactors`, `feedState`), `state.ts` (`normalizeState`, `mergeStates` LWW conflict resolution), and round-trip restore of real `schemaVersion: 1` `.zip` backups.
  - Add a GitHub Actions workflow to run `tsc --noEmit`, `vitest run`, `vite build`, and publish `dist/` to GitHub Pages (`.gitignore` already excludes `node_modules/` and `dist/`).

**Exit Criteria**
- Clean Preact + Vite + TS build (`base: './'`) with zero `any` escapes in `src/core/`.
- Automated tests pass for `schemaVersion: 1` `.zip` backup restore, LWW merge, and climate calculations.
- Workbox PWA shell installs and loads offline.

---

### Phase 2 — Design-Approved App UI in Preact (From Printable Report to Mobile-First PWA)

**Prerequisite**: **User sign-off on interactive UI mocks** covering mobile + desktop layouts, light/dark themes, all 4 main tabs, Plant Detail, and the Botanical DB picker before Preact UI implementation begins.

**Goals**
Replace the single-page "long printable report" layout (`index.html` stacking `today`, `obsSection`, `calSection`, `whSection`, `rodSection`, `fzSection`, and all expanded cards in `main.list`) with a fast, touch-friendly, multi-view Preact application shell.

**Deliverables**
- **Responsive App Shell**:
  - **Mobile**: Persistent **Bottom Navigation Bar** with 4 focused top-level views plus a prominent **`+` Quick Action** trigger (Log Observation / Add Plant):
    1. **Сегодня (Today)** — Daily action cockpit.
    2. **Растения (Garden)** — Scannable plant catalog & dedicated Plant Detail view.
    3. **Журнал (Journal)** — Photo-first observation feed.
    4. **Обзор (Insights)** — Reference charts, maps, fertilizers, and settings.
  - **Desktop / Tablet**: Collapsible left **Navigation Rail** and master-detail split layout where selecting a plant opens its detail pane without losing list context.
- **View Designs**:
  - **Сегодня (Today Cockpit)**:
    - Actionable **Due Queue** (plants due for watering or feeding today/overdue) with 1-tap completion and an **Undo toast** instead of accidental permanent clicks.
    - Compact weather strip (4-part summary + soil-drying factor pill) and concise direct-sun dayline bar.
    - Active health/problem alert banner for plants with unresolved `проблема` observations.
  - **Растения (Garden Catalog + Dedicated Plant Detail Screen)**:
    - Compact grid/list cards showing thumbnail, name, watering countdown badge, bloom/indoor chips, and instant search + filter chips (`due`, `indoor`, `bloom`, `problem`).
    - Tapping a plant opens a dedicated **Plant Detail** screen (route/view, not an inline accordion):
      - Swipeable photo carousel (`own` / `ref` / `flw` + recent observation photos) with pinch/zoom lightbox.
      - Sticky quick-action bar: **Полил (Water)**, **Удобрил (Feed)**, **Дома (Indoor toggle)**, **+ Наблюдение**, **Редактировать**.
      - Focused sub-tabs: **Обзор (Overview)**, **История и развитие (History & Development)**, **Уход и ботаника (Care & Botany)**.
  - **Журнал (Observation Journal)**:
    - Photo-first timeline with plant & tag filters and a streamlined mobile capture flow (camera/gallery -> instant preview -> tags -> save).
  - **Обзор (Insights & Settings)**:
    - Dedicated sub-views for **Календарь цветения** (Bloom Calendar), **История поливов** (6-Month Watering Chart), **Родина** (World Origin Map using `data/world-map.json`), **Удобрения** (Fertilizers), and **Настройки / ZIP Бэкап**.
- **Visual Continuity**:
  - Preserve the existing botanical design tokens from `styles/main.css` (warm sage background `#DFE5DA`, leaf green `#2D6848`, dark mode palette, `Alegreya` / `IBM Plex Sans` / `IBM Plex Mono` typography, custom SVG icons) while improving spacing, tap targets (`>= 44px`), and mobile safe-area handling.

**Exit Criteria**
- No multi-section vertical report stacking; every top-level feature is reachable in 1–2 taps.
- Opening a plant navigates cleanly to a dedicated Plant Detail screen with working back navigation (including browser/Android hardware back button).
- Full mobile usability verified at typical phone viewports (360px–430px) in both light and dark themes.

---

### Phase 3 — Botanical Database (Species vs. Specimen Model)

**Goals**
Eliminate manual typing of binomial names, origins, and bloom/care metadata by separating verified botanical species definitions from individual potted plants on the balcony.

**Deliverables**
- **Species vs. Specimen Data Model (`schemaVersion: 2`)**:
  - **`BotanicalSpecies`** (reusable reference entry):
    - `id`, canonical `scientificName` (binomial) + `synonyms[]`, `family`.
    - `commonNames`: `{ ru: string[]; en: string[] }`.
    - `origin`: `{ regionRu, regionEn, continent, countriesIso: number[], climateZone }` (directly compatible with `data/world-map.json`).
    - **Hemisphere-Neutral Phenology**: Store bloom and active-growth/feeding windows relative to the **Northern Hemisphere** (or botanical season tags) and automatically shift by `+6` months when `settings.lat < 0` (so Southern Hemisphere locations like Sydney display accurate local bloom/feed calendars without per-plant manual editing).
    - `isNonFlowering`: boolean (for ferns/foliage plants like *Dicksonia antarctica*).
    - `careDefaults`: `sun`, `water`, `iv` `[summerDays, winterDays]`, `mist`, `minTempC`, `humidityPref`, `indoorSuitable`, `toxicityNotes`.
    - `commonPestsAndIssues`: structured list used both as user tips and as grounding context for Phase 5 diagnosis.
    - `provenance`: `{ source: 'bundled' | 'gbif' | 'wikidata' | 'manual'; sourceId?: string; verifiedAt: string }`.
  - **`Plant` (Specimen)**:
    - Links via `speciesId` (nullable for custom/unlinked plants).
    - Stores individual specimen attributes: custom display name/nickname (e.g., differentiating multiple citrus pots), pot/placement (`west`, `indoor`), personal photos (`own`/`ref`/`flw`), watering/feeding/home logs, and optional user overrides for intervals or care notes.
- **Hybrid Offline-First Lookup & Autocomplete**:
  1. **Bundled Curated Catalog (`data/botanical-db.json`)**: Ship 200–500 curated balcony, indoor, herb, citrus, succulent, and subtropical species with instant offline fuzzy search across Russian, English, and Latin names. Selecting a species auto-populates binomial name, origin region/countries, bloom months, sun/water defaults, and fertilizer guidance.
  2. **Optional Online Taxonomy Lookup**: When connected and a species is absent from the offline bundle, query authoritative open botanical/encyclopedic APIs (**GBIF Species API** for canonical taxonomy/synonyms; **Wikidata / Wikipedia** for Russian/English common names and origins; **POWO / Kew** where accessible). **Never** use an LLM to fabricate taxonomy or native distribution.
  3. **Custom Local Species Library**: User-added or API-fetched species are cached in `IndexedDB` and included in `.zip` backups so offline restore remains self-contained.
- **Migration**:
  - Automatic non-destructive matcher that suggests or links existing `schemaVersion: 1` plants to `BotanicalSpecies` by `lat` / `en` / `ru` without overwriting user-written care notes.

**Exit Criteria**
- Adding a common plant requires searching and selecting one autocomplete result—zero manual typing of Latin names, origin continents, or bloom months.
- Southern and Northern Hemisphere bloom calendars render accurately from the same `BotanicalSpecies` entry.
- Existing `schemaVersion: 1` gardens import cleanly and offer one-click species linking.

---

### Phase 4 — Plant Development Timeline & Deterministic Health Tracking (Offline-First)

**Goals**
Make plant progression, seasonal cycles, and problem-to-recovery arcs visible and analyzable 100% offline using structured observations and deterministic heuristics—before introducing any AI.

**Deliverables**
- **Structured Observation Extensions (`schemaVersion: 2`)**:
  - Optional `healthStatus`: `'thriving' | 'stable' | 'stressed' | 'critical' | 'recovering'`.
  - Quick-pick `symptoms[]`: standardized chips (e.g., yellowing leaves, brown/crispy tips, wilting despite wet/dry soil, white cottony pests, sticky residue/scale, leaf drop, sun scorch, stunted growth, root crowding).
  - Optional `linkedObservationId` / issue-arc grouping to connect `проблема` -> intervention (`пересадка`, `обрезка`, pest cleanup) -> recovery (`рост`).
  - Backwards-compatible: existing free-text observations with `tags[]` remain valid without migration errors.
- **Plant Development View (on Plant Detail → History & Development)**:
  - **Chronological Growth & Health Strip**: Timeline filtering by lifecycle events (`рост`, `цветение`, `пересадка`, `обрезка`, `проблема`) with inline photo thumbnails.
  - **Photo Comparison Tool**: Side-by-side and swipeable **"Then vs. Now"** viewer comparing any two dated observation photos or baseline `own` vs. latest observation photo.
  - **Deterministic Care & Lifecycle Rollups**:
    - Time in collection, total waterings/feedings, actual average watering interval vs. configured target (`interval()`), and compliance/overdue trends.
    - Weather-correlated water stress indicator (combining watering gaps with Open-Meteo `past_days` temperature/humidity spikes).
    - Year-over-year bloom record (actual observed `цветение` months vs. `BotanicalSpecies` expected bloom window).
    - Active vs. resolved problem tracker.
- **Transparent Rule-Based Health Alerts**:
  - Deterministic, zero-hallucination warnings shown with exact reasons:
    - Unresolved `проблема` observation older than 14 days with no follow-up note.
    - Shade/fern sensitivity alert (`sun <= 1` outdoors during high UV/heatwave days, especially on a `west`-facing balcony).
    - Overwatering risk flag when watering cadence is significantly shorter than seasonal/weather-adjusted interval (`nextWin`) during cool/humid periods.

**Exit Criteria**
- Every plant's Detail screen renders a complete chronological development view and photo comparison offline.
- Users can log structured symptoms and track problem -> treatment -> recovery arcs in < 15 seconds.
- Rule-based alerts clearly cite the underlying dates, weather values, or observation records.

---

### Phase 5 — Safety-First Gemini Integration

**Goals**
Provide rich per-plant development summaries and careful, evidence-grounded differential diagnostics using Gemini—explicitly engineered with strict guardrails to counter the overconfident, plant-killing hallucinations seen when using fast models like Gemini Flash without constraints.

#### Model Policy & Key Architecture
- **Configurable Model Starting with Gemini Flash**:
  - Start with **Gemini Flash** (`gemini-2.5-flash`) as the initial default for fast, low-cost experimentation, paired with a **1-click model selector in Settings** to switch to **Gemini Pro** (thinking/reasoning enabled) whenever deeper diagnostic accuracy is desired or if Flash fails eval thresholds.
  - Because Flash is the initial default, **every anti-hallucination and plant-safety guardrail below is mandatory from day one** (not optional).
- **API Key Handling**:
  - **BYOK (Bring Your Own API Key)** entered in Settings and stored locally on the device (`IndexedDB` / `localStorage`, excluded from `.zip` backups by default so shared backups never leak secrets).

#### Anti-Hallucination & Plant-Safety Guardrails
1. **Grounded Multimodal Context Pack**:
   Every diagnostic or development request assembles a structured, timestamped packet:
   - Verified `BotanicalSpecies` profile (`scientificName`, native climate, `sun`/`water`/`minTempC`, `commonPestsAndIssues`).
   - Balcony environment (`settings.facing`, hemisphere/lat, indoor `home` flag).
   - Last 30 days of actual watering/feeding dates + computed `nextWin` and Open-Meteo weather summary.
   - Complete chronological observation history (`[YYYY-MM-DD]`, tags, structured symptoms, text).
   - Visual evidence: baseline healthy photo (`own` or earliest `рост` photo) alongside current problem photo(s) so the model compares against the plant's own baseline.
2. **Strict Structured JSON Output (`responseSchema` + Zod Validation)**:
   Gemini must return a validated JSON contract—never an unformatted wall of confident prose:
   - **`developmentNarrative`**: Chronological summary where every factual statement must cite an explicit observation date (`[YYYY-MM-DD]`). System prompt strictly forbids inventing unlogged repottings, pests, or care events.
   - **`insufficientEvidence` (boolean) & `confidence` (`high | medium | low`)**: Explicit uncertainty calibration. If photos are blurry, roots/soil aren't visible, or history is sparse, the model is instructed to set `insufficientEvidence: true` and `confidence: 'low'`.
   - **`clarifyingQuestions[]`**: Diagnostic checks the user must inspect first (e.g., *"Is the soil 3 cm below the surface soggy or bone dry?"*, *"Are there white cottony clusters or webbing on the undersides of leaves?"*) before taking irreversible action.
   - **`differentialHypotheses[]`** (2–3 ranked causes): Each hypothesis includes `cause`, `likelihood`, `evidenceFor[]` (citing dates/visual cues), and `evidenceAgainst[]`.
   - **`safeFirstSteps[]` vs. `doNotDoWarnings[]`**:
     - `safeFirstSteps[]`: Reversible, low-risk diagnostic or stabilization actions (quarantine from neighboring plants, gentle mechanical wipe, checking drainage/root smell, moving out of harsh afternoon sun).
     - `doNotDoWarnings[]`: Mandatory explicit warnings against common fatal errors (e.g., **do not fertilize** a dehydrated/root-rotted/heat-stressed plant; **do not soak** already waterlogged soil; **do not apply harsh soaps/oils** to sensitive ferns or thin foliage without spot-testing; **do not repot immediately** during acute heat shock unless root rot is confirmed).
3. **Google Search Grounding & Authoritative Citations**:
   - Enable search grounding in Gemini calls so species-specific sensitivity and pest-treatment details are cross-checked against authoritative horticultural sources (e.g., RHS, Kew/POWO, ANBG, UC IPM) and rendered as clickable source links.
4. **Proposal-Only UX, Auditability & Caching**:
   - AI output **never** silently alters watering intervals, `BotanicalSpecies` fields, or care schedules. Any suggested schedule adjustment renders as a side-by-side diff proposal with **Применить (Apply)** / **Отклонить (Dismiss)**.
   - Responses are cached locally in `IndexedDB` keyed by `(plantId, contextHash, model)` so repeated views cost zero tokens and work offline.
   - Every AI card displays the model name, generation timestamp, confidence badge, and a **"Помогло? (Did this help?)"** feedback toggle recorded in plant history.
5. **Real-Case Evaluation Harness**:
   - Maintain a local/CI evaluation script (`evals/`) using anonymized real historical scenarios (e.g., tree fern frond drying + mealybug recovery, overwatering vs. west-balcony heat stress, ambiguous single-photo cases).
   - Score every prompt/model update on:
     - **Citation fidelity** (0 fabricated dates or unlogged actions).
     - **Epistemic restraint** (correctly asks clarifying questions and outputs `low` confidence on ambiguous inputs).
     - **Safety compliance** (zero fatal recommendations such as fertilizing acute stress or recommending unsafe treatments on sensitive species).

**Exit Criteria**
- Evaluation harness passes all safety, citation, and uncertainty benchmarks before enabling the feature in the UI (highlighting whether Flash passes or requires switching the default to Pro).
- Users can generate a cited development summary and a safe differential diagnosis from any Plant Detail page, inspect `doNotDoWarnings`, answer clarifying questions to refine a diagnosis, and view cached analyses offline.

---

## 4. Finalized Decisions

1. **UI Framework, Mocks & Migration Strategy**: **Approved — Fresh Preact + Vite + TypeScript scaffold** on branch `v2-preact` (porting only the pure `src/core/*.ts` domain modules rather than rewriting `js/main.js` report DOM code), with interactive UI mocks approved.
2. **Gemini API Key & Model**: **Approved — BYOK in browser Settings**, starting with **Gemini Flash** initially (with a 1-click model selector in Settings to upgrade to Gemini Pro) protected by full anti-hallucination guardrails and the real-case eval harness.
3. **Botanical Database Initial Scope**: **Approved — Curated ~200–300 species JSON bundle** tailored to balcony, indoor, herb, citrus, and subtropical plants (with optional live GBIF/Wikidata lookup as a later enhancement).
4. **Legacy `localserver` Compatibility**: **Approved — Dropped** in v2 (no `balcony-garden-history` import/export; full compatibility preserved for v1 `garden.json`, `.zip` backups, and `mygarden_db`).
