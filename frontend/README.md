# BI Tools web (React spike)

Prototipe migrasi UI web ke React + TypeScript + Vite.

Fokus spike:

- React Flow untuk render graph lineage.
- ELK.js (`elkjs`) untuk layout compound graph di Web Worker.
- Custom node untuk kartu lineage dan grup.
- Build statis siap disalin ke samping executable.

## Perintah

```powershell
cd frontend
npm ci
npm run dev       # dev server Vite
npm run build     # hasil ke frontend/dist
npm run typecheck
```

Build output `frontend/dist` tidak di-commit (lihat `.gitignore`).

## Status

Spike ini berdiri sendiri dan belum disajikan oleh server Python. Integrasi
`web_root`, token bootstrap, API client, dan packaging dilakukan pada fase
berikutnya di branch `rewrite/react-web`.
