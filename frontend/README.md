# BI Tools web (React)

Migrasi UI web ke React + TypeScript + Vite. Fase 1 menyediakan fondasi
React di `/next/`; UI lama tetap di `/`.

## Stack migrasi (wajib)

- Vite, TypeScript strict, React 19.
- TanStack Query (server state) dan Zustand (UI state).
- **TanStack Table + TanStack Virtual** untuk semua tabel data.
- **@xyflow/react + elkjs Web Worker** untuk Lineage.
- **Radix UI** untuk dialog, menu, tooltip, popover, dan combobox.
- lucide-react untuk ikon.
- CSS global (token/reset/primitif) + **CSS Modules per komponen**.
- Vitest + Testing Library + **@playwright/test**.
- Tipe API dari OpenAPI FastAPI lewat `openapi-typescript`.

Aturan paritas: legacy `/` adalah acuan visual; React di `/next/`. Jangan
menghapus `web/`, merge ke `main`, atau merilis `0.15.0` sebelum paritas
disetujui. Verifikasi pada 1280/1440/1920 dan state berisi data.

### CSS Modules

`src/styles.css` hanya berisi token, reset, dan primitif layout global.
Seluruh gaya komponen berada di `src/styles/app.module.css` dan dipakai lewat
helper `s()` (`src/styles/classes.ts`) supaya nama kelas selalu ter-hash.
Jangan menulis `className="..."` atau `className={`...`}` langsung di
`src/components`/`src/views`; gunakan `className={s("...")}`. Kelas pihak
ketiga (React Flow) dibungkus `:global(...)` di modul. Elemen yang dipakai uji
Playwright memakai `data-testid`, bukan nama kelas. Dijaga oleh
`src/styles/classes.test.ts`.

## Perintah

```powershell
cd frontend
npm ci
npm run dev       # Vite dev server (proxy /api ke server Python)
npm run build     # hasil ke frontend/dist
npm test          # Vitest
npm run test:e2e  # Playwright (butuh server Python aktif)
npm run typecheck
```

Generate tipe OpenAPI (dari root repo):

```powershell
python frontend/scripts/export_openapi.py
cd frontend
npm run api:types
```

## Mode pengembangan

- Jalankan `python -m server --no-browser` dari root repo.
- Jalankan `npm run dev` dari `frontend/`.
- Buka `http://127.0.0.1:5173/`.

Vite mem-proxy `/api` ke server Python dan menyuntikkan cookie token dari
`data/server.json` khusus untuk dev. Token tidak ditulis ke log atau HTML.

## Mode build

```powershell
npm run build
python -m server --no-browser
```

Buka link sesi dari console, lalu:

- `/` untuk UI lama,
- `/next/` untuk UI React.

`/next/` memakai cookie sesi yang sama; `?t=<token>` juga bisa langsung
dipakai di `/next/` dan akan diarahkan ke `/next/` tanpa token.

## Status

- Shell, sidebar, tema, toast.
- System overview dengan data asli + daftar job terakhir.
- Settings: account, shared database, RLS, path database, UI preferences, extraction defaults, stop server.
- Backup and Restore: workspace/items, folder/prefix, job backup live (SSE + polling fallback), history, tab Restore (file backup, workspace/item tujuan, validate/overwrite, job restore, hasil).
- Partitions: workspace/model picker, inventory job, grouped partition table, selection, refresh dengan konfirmasi PROCESS.
- Compare model: source/target dataset atau Desktop, 11 opsi ALM, job compare, statistik, filter item, diff baris, export CSV/script.
- Generate TSD: source local/service, report/model picker, extraction + TSD job, opsi dokumen/screenshot/RLS, rebuild dari workbook, preview HTML.
- Analysis: dataset picker, opsi report usage/workspace/personal/refresh, run job, ringkasan, 10 tab tabel (All results, Tables, Relationships, Report results, DAX, M, Unloaded, Health, Best practice, Roles), pencarian, baris dapat di-expand (grup pemakaian), menu baris (copy, detail, lineage, expression, preview, raw metadata), dialog detail (Properties/Usage/Dependencies/Raw JSON), dialog lineage React Flow (arah/depth/kategori, graph + outline compact/full), ekspor tab aktif.
- Lineage: state database, pencarian report/dataset/workspace + filter tipe node, kanvas React Flow (posisi dari server, pan/zoom/fit, minimap), arah upstream/downstream (sisi lain diredupkan), depth 1-15, detail node, reroot lewat double-click, ekspor CSV.
- Tiap view di-lazy-load sebagai chunk terpisah; React Flow hanya dimuat saat Lineage dibuka.
- Console log SSE, copy, auto-scroll, Verbose.
- Build `frontend/dist` tidak di-commit.
