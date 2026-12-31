# The Energy Chart — Caffeine Tracker Companion

Personal caffeine & beverage tracker companion synced directly with Google Sheets (`2026-sheet`, `2027-sheet`, …).

## Project Structure

- [`api/`](api/) — Cloudflare Worker API (TypeScript) bridging Google Sheets API v4 with Service Account auth, chronological row insertion/sorting, and strict private-notes filtering. Also serves `web/dist` via Workers Static Assets at `https://caffeine.dart-frog.net`.
- [`web/`](web/) — Carbonated-style React + Vite PWA (pastel pink + chill dark green, pure CSS/SVG/Canvas shapes, zero AI images) with:
  - **Add Drink** tab (last-drink default, live-ticking 5-minute clock, searchable drink catalog, portion quick-scale, offline IndexedDB queue, and **WebXR 3D AR Cup Measurer** with bottom-offset stem slider)
  - **Explore Data** tab (public! Time-range + category filters, 8 KPI cards, active 5h half-life curve, daily caffeine heatmap, and full analytics charts)
  - **History Log** tab (newest-first chronological feed; private `Note` column strictly hidden unless authenticated)
- [`plasma-widget/`](plasma-widget/) — Native KDE Plasma 6 QML panel widget (`net.dartfrog.caffeine`) with carbonated bubble header, live 5-min clock, drink preset selector, portion scaling, and offline queue.

## Commands

```bash
npm run test        # Run API + Web unit tests
npm run typecheck   # Type-check API + Web
npm run build       # Build Web PWA into web/dist
npm run deploy      # Build Web PWA and deploy Worker + Static Assets to Cloudflare
```

## KDE Plasma 6 Widget

```bash
./plasma-widget/install.sh
```
