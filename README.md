# MyGarden — Offline-First Plant Care & Observation PWA

**MyGarden** is a zero-backend, offline-first Progressive Web App (PWA) for Android and desktop browsers. All plant catalogs, watering/feeding histories, observations, and photos are stored locally on your device (`IndexedDB`), with **one-file `.zip` backup & restore** (`garden.json` + `photos/*.jpg`) via Android's native Share sheet (e.g. **"Save to Drive"**) or file download.

The Git repository contains **zero personal data**—only generic app code, world geography outlines, and icons.

---

## Features

- **100% Local-First & Offline**: Cached app shell via Service Worker (`./sw.js`) and persistent storage in `IndexedDB` (`mygarden_db`). Works on your balcony with zero network dependency and zero cloud account setup.
- **ZIP Archive Backup & Restore (Android Sweet Spot)**:
  - Tap **Бэкап** (or **Поделиться / Сохранить ZIP** in Settings) to bundle `garden.json` and all photos into a single `.zip` and send it straight to **Google Drive**, **Syncthing**, or **Downloads** using Android's Share sheet.
  - Tap **Восстановить из ZIP** on any phone to restore or merge your entire garden and photos in one step.
- **Observations & Camera/Gallery Photos**:
  - Capture photos directly from your phone camera (`capture="environment"`) or pick from gallery.
  - Photos are resized (`<= 1280px` JPEG) in `<canvas>` client-side, stripping EXIF/GPS metadata before storing locally.
  - Tag observations (`цветение`, `рост`, `проблема`, `пересадка`, `обрезка`), filter the global observation feed, or view notes on each plant card.
- **Full Plant Care Dashboard**:
  - Solar dayline, seasonal temperature curve, and Open-Meteo weather drying adjustment for your configured location.
  - Watering & feeding schedules, indoor (`Дома`) adjustment, 6-month multi-plant watering chart, bloom calendar, fertilizer guide, and interactive world origin map.

---

## Deploying to GitHub Pages

1. Push this `mygarden` repository to GitHub (public or private).
2. In GitHub repository **Settings → Pages**:
   - Source: **Deploy from a branch**
   - Branch: `master` / `/ (root)`
3. Your app will be served at `https://<your-username>.github.io/<repo-name>/`.
   - All asset paths in the app are relative (`./`), so subpath hosting works out of the box.

---

## Installing on Android

1. Open `https://<your-username>.github.io/<repo-name>/` in **Chrome on Android**.
2. Tap the browser menu (**⋮**) → **Install app** (or **Add to Home screen**).
3. Launch **Мой Сад** from your home screen as a standalone app.

---

## Backing Up to Google Drive (No OAuth Setup Required)

1. Tap **Бэкап** in the top bar (or **Настройки → Поделиться / Сохранить ZIP**).
2. In Android's share sheet, choose **Drive** (**Save to Drive**) to save `mygarden-backup-YYYY-MM-DD.zip`.
3. To restore onto a new device, open **Настройки → Восстановить из ZIP** and select the `.zip` file.

---

## Data Sources & Attribution

The bundled botanical reference data (`public/data/botanical-db.json`) and live weather integration use data from third-party open datasets under their respective licenses:

- **GBIF Backbone Taxonomy** ([gbif.org](https://www.gbif.org/)) — licensed under CC BY 4.0 (taxonomic classification and species matching).
- **World Checklist of Vascular Plants (WCVP / POWO)**, Royal Botanic Gardens, Kew ([powo.science.kew.org](https://powo.science.kew.org/)) — licensed under CC BY 3.0 (native distribution regions).
- **Wikidata** ([wikidata.org](https://www.wikidata.org/)) — CC0 1.0 Public Domain (multilingual names and Wikipedia links).
- **Open-Meteo** ([open-meteo.com](https://open-meteo.com/)) — licensed under CC BY 4.0 (runtime weather forecasts).

---

## License

This project is licensed under the **MIT License** — see [LICENSE](./LICENSE) for details.

