## Tujuan

Jelaskan perubahan dan masalah yang diselesaikan.

## Cara uji

- [ ] `python -m unittest discover -s tests -t .`
- [ ] `python -m flake8 core server cli sync tests`
- [ ] `RUN_WEB_SMOKE=1 python -m unittest tests.test_web_smoke` (bila menyentuh `web/` atau `server/`)

## Dampak

- [ ] Perubahan hanya dokumentasi/konfigurasi
- [ ] Menyentuh `core/`, `web/`, `server/`, `cli/`, atau `sync/`
- [ ] Mengubah format workbook/ekspor/API
- [ ] Perlu perubahan `CHANGELOG.md`

## Catatan rilis

- [ ] Tidak perlu bump versi
- [ ] Perlu bump versi pada PR rilis terpisah
