# Keamanan dan Kepatuhan — BI Tools

| | |
|---|---|
| Versi aplikasi yang diperiksa | 0.15.0 (`core/version.py`) |
| Tanggal pemeriksaan | 9 Desember 2026 |
| Metode | Pemeriksaan statis kode repositori dan dokumentasi publik Microsoft |
| Pengujian ke tenant | **BELUM DIVERIFIKASI** (lihat Bagian 5) |
| Sifat dokumen | Deskriptif. Bukan pendapat hukum dan bukan pernyataan kepatuhan |
| Kebijakan pelaporan kerentanan | [`SECURITY.md`](../SECURITY.md) |

Dokumen ini menjelaskan apa yang dibaca, ditulis, dan disimpan oleh BI Tools, siapa
yang dapat melihat hasilnya, serta syarat yang harus dipenuhi agar pemakaiannya
sesuai ketentuan Microsoft. Setiap klaim menyebut berkas dan fungsi tempat klaim
itu dapat diperiksa ulang. Klaim yang belum terbukti ditandai
**BELUM DIVERIFIKASI**.

## Cara membaca dokumen ini

- **Metadata** berarti keterangan *tentang* objek: nama tabel, nama kolom, tipe
  data, ekspresi DAX, query M, relasi, role, dan ukuran penyimpanan.
- **Definisi** berarti berkas sumber objek: `definition/**` report (PBIR) atau
  `model.bim`/TMDL semantic model.
- **Data** berarti isi baris: nilai kolom dan nilai measure hasil evaluasi.
- Metadata dapat memuat informasi sensitif. Nama server, nama database, dan
  query M yang ditulis manual sering memuat nama sistem internal, dan query M
  dapat memuat nilai literal yang diketik langsung (`Table.FromRows`,
  `Text.FromBinary`, parameter yang di-*hardcode*).

---

## Ringkasan satu halaman

### Apa yang dibaca

1. **Definisi report** dari berkas `.pbix` lokal (`Report/definition/**` untuk
   PBIR, atau `Report/Layout` untuk PBIR-Legacy) — `core/pbix.py::extract_pbix_definition`,
   `core/legacy_report.py::decode_legacy_report`.
2. **Metadata model** lewat XMLA/ADOMD: DMV `TMSCHEMA_*` dan `DISCOVER_*`,
   termasuk ekspresi DAX measure, query M partisi, relasi, role, dan RLS —
   `core/model.py`, `core/column_stats.py`, `core/xmla_client.py`.
3. **Definisi report dan model dari Power BI Service** lewat Fabric REST
   `getDefinition` — `core/fabric_api.py`.
4. **Metadata workspace, dataset, report, dataflow, dashboard, dan datasource**
   lewat Power BI REST — `core/lineage_api.py`.
5. **Metadata lintas workspace** lewat Scanner API untuk program sync —
   `sync/admin_api.py`.
6. **Nilai data** pada dua fitur: *Preview values* (DAX `TOPN`, maksimum 500
   baris) dan *screenshot TSD* (report dirender di Chromium lalu diambil
   gambarnya) — `core/analysis_query.py`, `core/pbi_capture/`.
7. **Kredensial** dari `.env` (CLI/sync) dan dari login akun 365 (web).

### Apa yang ditulis

| Tujuan | Isi | Lokasi |
|---|---|---|
| Folder output | Workbook XLSX, HTML TSD, JSON, CSV, PNG screenshot | `outputs/` |
| Database lokal | Katalog workspace, hasil scan lineage, cache analisa (CLI) | `data/bi_tools.db` |
| Preferensi | Tenant ID, path, RLS username/roles, opsi tampilan | `data/settings.json` |
| Penanda server | Port dan token sesi lokal | `data/server.json` |
| Cache token | Refresh token akun 365 (dihapus saat **Sign out**) | `%LOCALAPPDATA%\.IdentityService\bi-tools.nocae` |
| Power BI Service | Definisi model/report (Restore) dan perintah refresh partisi | Melalui REST/XMLA |
| SharePoint | Snapshot SQLite dan checksum | Document library tujuan (program sync) |

### Apa yang disimpan

- Workbook menyimpan **ekspresi DAX dan query M utuh**, termasuk nama server,
  nama database, dan nilai literal yang ada di dalam query.
- Screenshot menyimpan **angka yang tampil di visual** report.
- Snapshot menyimpan **metadata seluruh workspace yang dipindai**, termasuk
  nama datasource dan hubungan antar item.
- Berkas di `outputs/` dan `data/` **tidak dienkripsi**. Perlindungannya
  bergantung pada izin folder Windows dan izin folder SharePoint.

### Siapa yang bisa melihat

| Pihak | Dapat melihat |
|---|---|
| Akun Windows yang menjalankan aplikasi | Seluruh `outputs/`, `data/`, dan cache token |
| Akun lain di komputer yang sama dengan akses ke folder aplikasi | Seluruh `outputs/` dan `data/` |
| Siapa pun dengan akses baca ke folder SharePoint snapshot | Metadata lintas workspace, termasuk workspace yang bukan haknya |
| Penerima berkas hasil ekspor (XLSX/HTML/PNG) | Definisi, metadata, dan nilai yang ada di dalam berkas itu |

Aplikasi web hanya mendengarkan di `127.0.0.1` dan memakai token sesi lokal
(`server/security.py`), sehingga tidak dapat diakses dari komputer lain.

---

## 1. Akses per fitur

Kolom **Izin minimum** mengikuti dokumentasi Microsoft (Bagian 2), bukan hasil
pengujian. Kolom **Identitas** menunjukkan akun yang dipakai aplikasi saat
memanggil API.

| # | Fitur | API/protokol | Endpoint/query | Jenis | Izin minimum | Identitas | Berkas dihasilkan |
|---|---|---|---|---|---|---|---|
| 1 | Ekstraksi report `.pbix` lokal | Berkas lokal (ZIP) | `Report/definition/**` atau `Report/Layout` | Definisi | Akses baca ke berkas | Proses lokal, tanpa login | `outputs/Report_Metadata.xlsx` |
| 2 | Ekstraksi model Power BI Desktop | ADOMD ke instance lokal | DMV `TMSCHEMA_*`, `DISCOVER_*` | Metadata + definisi (DAX/M) | Akses ke instance Desktop | Akun Windows | `outputs/Semantic_Model_Metadata.xlsx` |
| 3 | Ekstraksi model dari Service | XMLA (ADOMD) | DMV `TMSCHEMA_*`, `DISCOVER_*` | Metadata + definisi (DAX/M) | Build | Akun 365 (web) / service principal (CLI) | Workbook model |
| 4 | Ekstraksi report dari Service | Fabric REST | `POST /v1/workspaces/{ws}/reports/{id}/getDefinition` | Definisi | Read + Write | Akun 365 / service principal | Workbook report |
| 5 | Analisa semantic model | XMLA + Fabric REST | DMV + `getDefinition` (+ `?format=TMSL`) | Metadata, definisi, ukuran | Build; Read + Write untuk definisi report | Akun 365 | XLSX/JSON/CSV di `outputs/` |
| 6 | **Preview values** | XMLA (DAX) | `EVALUATE TOPN(n, ...)`, `EVALUATE ROW(...)`, `n` 1–500 | **Data** | Build | Akun 365 | Tidak ditulis ke disk |
| 7 | **Screenshot TSD** | Power BI REST + Chromium | `GET groups/{ws}/reports/{id}`, `GET groups/{ws}/datasets/{id}`, `POST GenerateToken`, `app.powerbi.com/reportEmbed` | **Data** (nilai pada visual) | Read pada report dan Build pada dataset — **BELUM DIVERIFIKASI** untuk kombinasi minimumnya | Akun 365 (web) / service principal (CLI) | PNG di `outputs/TSD_assets/` |
| 8 | Render dokumen TSD | Lokal | — | Turunan definisi + metadata | — | — | HTML di `outputs/` |
| 9 | Scan lineage dan katalog | Scanner API + REST member | `POST admin/workspaces/getInfo`, `GET admin/workspaces/scanStatus/{id}`, `GET admin/workspaces/scanResult/{id}`, `GET admin/workspaces/modified`, `GET groups`, `groups/{ws}/datasets\|reports\|dataflows\|dashboards`, `.../datasources`, `.../tiles` | Metadata + datasource | Fabric administrator | Service principal | `data/bi_tools.db` |
| 10 | Unggah snapshot | Microsoft Graph | `sites/{site}/drives/{drive}/...` | Metadata lintas workspace | `Sites.Selected` (atau `Sites.ReadWrite.All`) | Service principal | `.db` + `.sha256` di SharePoint |
| 11 | Baca snapshot dan lineage | SQLite lokal (read-only) | Query baca | Metadata | Akses baca ke berkas | Akun Windows | — |
| 12 | Compare model | XMLA (TOM, read-only) lewat proses CLI anak | Serialisasi TMDL/TMSL | Definisi | Build | Akun 365 / service principal | CSV + manifest di `outputs/` |
| 13 | Backup | Fabric REST | `getDefinition` model dan report | Definisi | Read + Write | Akun 365 | ZIP di folder backup |
| 14 | **Restore** | Fabric REST | `POST .../updateDefinition`, create model/report | **Tulis** | Read + Write | Akun 365 | — |
| 15 | **Refresh partisi** | XMLA (TOM, TMSL) | `{"refresh": {...}}` | **Tulis** | Write (Contributor ke atas) | Akun 365 / service principal | — |
| 16 | Cek pembaruan | HTTPS | `GET api.github.com/repos/bayuokta/bi-tools/releases/latest` | Versi publik | — | Tanpa identitas | Cache di memori 15 menit |
| 17 | Katalog custom visual | Berkas lokal | `rules/custom_visuals.json` | Katalog publik | — | — | — |
| 18 | Aset capture dari CDN | HTTPS | `cdnjs.cloudflare.com/ajax/libs/powerbi-client/2.19.1/powerbi.min.js` | Kode pihak ketiga | — | Tanpa identitas | Tidak disimpan |

### Catatan per fitur

**Baris 2 dan 3 — DMV.** DMV tertentu hanya tersedia bagi identitas yang punya
izin database admin. Bila izin itu tidak ada, query gagal dan aplikasi mencatat
kegagalan; aplikasi tidak menaikkan izin sendiri.

**Baris 4, 13, 14 — `getDefinition`.** Menurut dokumentasi Microsoft, operasi ini
mensyaratkan izin baca **dan** tulis pada item. Untuk item berlabel sensitivitas
dengan proteksi terenkripsi, ada syarat tambahan yang **BELUM DIVERIFIKASI**.

**Baris 6 — Preview values.** Query dijalankan dengan identitas yang sedang
login, sehingga RLS pengguna berlaku. Hasilnya ditampilkan di dialog dan tidak
ditulis ke `outputs/`, tetapi tetap terlihat di browser dan dapat disalin
manual oleh pengguna.

**Baris 7 — Screenshot.** Embed token dibuat per permintaan dan disajikan dari
HTTP handler di memori pada `127.0.0.1` dengan port acak
(`core/pbi_capture/capture.py:653-675`), tidak ditulis ke disk. Halaman embed
memuat `powerbi-client` dari CDN eksternal (baris 18). Gambar yang dihasilkan
disimpan sebagai PNG di `outputs/TSD_assets/` dan disematkan ke HTML sebagai
data URI, sehingga berkas HTML juga memuat angka tersebut.

**Baris 9 — Scanner API.** Permintaan mematikan tiga kelompok data:
`datasetSchema=False`, `datasetExpressions=False`, `getArtifactUsers=False`
(`sync/admin_api.py:117-121`). Yang tetap diminta adalah daftar workspace,
dataset, report, dataflow, dashboard, dan **datasource** beserta informasi
koneksinya (`datasourceDetails=True`).

**Baris 10 — Snapshot.** Snapshot adalah satu berkas SQLite berisi metadata
semua workspace yang berhasil dipindai. Aplikasi web membacanya sebagai satu
kesatuan; **tidak ditemukan penyaringan per pengguna** di
`core/lineage_service.py` maupun `server/shared_db.py`. Izin folder SharePoint
adalah satu-satunya pembatas.

**Baris 14 — Restore.** Menimpa berarti mengganti seluruh definisi item.
Tidak ada mekanisme pembatalan di aplikasi; pemulihan bergantung pada backup
sebelumnya.

**Baris 15 — Refresh partisi.** Satu perintah TMSL mengirim seluruh target
sekaligus dan tidak dapat dibatalkan setelah dikirim. Aplikasi meminta
konfirmasi tertulis (`PROCESS` di web, `--yes` di CLI).

---

## 2. Otorisasi menurut peran dan lisensi

### 2.1 Peran workspace

| Peran | Read | Build | Write |
|---|---|---|---|
| Admin | Ya | Ya | Ya |
| Member | Ya | Ya | Ya |
| Contributor | Ya | Ya | Ya |
| Viewer | Ya | Tidak | Tidak |

Sumber: [Semantic model permissions][perm] (akses 9 Desember 2026).

Konsekuensi untuk tool ini:

- Ekstraksi metadata XMLA (baris 2, 3, 5) membutuhkan **Build**.
- Pemegang **Build** setara *database reader*: RLS berlaku dan metadata internal
  model tidak terbuka.
- **Contributor ke atas** setara *database admin* pada model tersebut.
- Refresh partisi (baris 15) membutuhkan **Write**, jadi minimal Contributor.

Sumber untuk semantik Build/Write: [XMLA endpoint][xmla] (akses 9 Desember
2026).

### 2.2 Kapasitas dan setelan tenant

- Endpoint XMLA memerlukan kapasitas Premium, Fabric (F64 ke atas), atau
  lisensi per pengguna PPU. Sumber: [XMLA endpoint][xmla].
- Setelan tenant *"Allow XMLA endpoints and Analyze in Excel with on-premises
  semantic models"* dapat mematikan akses XMLA seluruh tenant.
- Setelan kapasitas menentukan XMLA **Off**, **Read**, atau **Read-write**.
  Pada **Read**, fitur tulis (baris 14 dan 15) gagal.

### 2.3 `getDefinition`

`getDefinition` untuk report dan semantic model mensyaratkan izin baca dan
tulis. Sumber: [semantic model][defm], [report][defr] (akses 9 Desember 2026).

Akibatnya, akun dengan peran **Viewer** tidak dapat memakai fitur 4, 5 (bagian
definisi report), 13, dan 14, meskipun ia dapat membuka report di browser.

### 2.4 Scanner API

- Memerlukan **Fabric administrator** atau service principal dengan izin admin.
- Kuota: 500 permintaan per jam, 16 permintaan bersamaan.
  Sumber: [Workspace Info][scan] (akses 9 Desember 2026).

### 2.5 Service principal dan RLS

Service principal **tidak dapat** menjadi anggota role RLS/OLS melalui
keanggotaan role. Sumber: [XMLA endpoint][xmla] (akses 9 Desember 2026).

Konsekuensi:

- Program **sync** dan perintah **CLI** memakai service principal
  (`core/auth.py::ServicePrincipal`). Metadata dan definisi yang dibacanya
  tidak disaring RLS.
- Aplikasi **web** memakai akun 365 yang login. XMLA memakai dialog MSOLAP
  dengan identitas pengguna, sehingga RLS pengguna berlaku.
- Screenshot memakai jalur yang sama di web dan CLI. Identitas RLS ditambahkan
  ke embed token hanya bila dataset mensyaratkannya: roles dikirim bila
  `isEffectiveIdentityRolesRequired`, username saja bila hanya
  `isEffectiveIdentityRequired`, dan tidak ada identitas bila keduanya tidak
  diminta (`core/pbi_capture/embed.py:84-141`). Nilainya berasal dari
  `RLS_USERNAME`/`RLS_ROLES` (CLI) atau preferensi halaman Pengaturan (web),
  sehingga hasil capture mewakili pengguna yang dikonfigurasi, bukan pengguna
  yang sedang menjalankan perintah.

### 2.6 Ringkasan harapan

Tabel berikut adalah **harapan** berdasarkan dokumentasi, bukan hasil uji.
Pembuktiannya ada di Bagian 5.

| Fitur | Tanpa peran | Viewer | Build saja | Contributor |
|---|---|---|---|---|
| Daftar workspace/dataset (REST) | Gagal | Berhasil bila anggota | Berhasil | Berhasil |
| Metadata XMLA | Gagal | Gagal | Berhasil | Berhasil |
| Preview values | Gagal | Gagal | Berhasil (RLS berlaku) | Berhasil |
| `getDefinition` | Gagal | Gagal (butuh Write) | Gagal (butuh Write) | Berhasil |
| Screenshot | Gagal | **BELUM DIVERIFIKASI** | **BELUM DIVERIFIKASI** | **BELUM DIVERIFIKASI** |
| Restore | Gagal | Gagal | Gagal | Berhasil |
| Refresh partisi | Gagal | Gagal | Gagal | Berhasil |
| Baca snapshot bersama (menurut kode) | Berhasil | Berhasil | Berhasil | Berhasil |

Baris terakhir adalah temuan, bukan harapan yang diinginkan: snapshot tidak
memeriksa peran pembacanya.

---

## 3. Library dan komponen pihak ketiga

### 3.1 Komponen .NET di `libs/`

Versi diambil dari metadata berkas (`ProductVersion`/`FileVersion`), diperiksa
9 Desember 2026. Tanda tangan digital diperiksa dengan
`Get-AuthenticodeSignature`.

| Komponen | ProductVersion | FileVersion | Penerbit di metadata | Tanda tangan | Fungsi | Lisensi |
|---|---|---|---|---|---|---|
| `Microsoft.AnalysisServices.AdomdClient.dll` | 19.120.1.0 | 17.0.103.16 | Microsoft Corporation | Valid, `CN=Microsoft Corporation` | Query DMV dan DAX | Proprietary Microsoft |
| `Microsoft.AnalysisServices.dll` | 19.120.1.0 | 17.0.103.16 | Microsoft Corporation | Valid | Objek model (TOM) | Proprietary Microsoft |
| `Microsoft.AnalysisServices.Core.dll` | 19.120.1.0 | 17.0.103.16 | Microsoft Corporation | Valid | Inti TOM | Proprietary Microsoft |
| `Microsoft.AnalysisServices.Tabular.dll` | 19.120.1.0 | 17.0.103.16 | Microsoft Corporation | Valid | Model tabular | Proprietary Microsoft |
| `Microsoft.AnalysisServices.Tabular.Json.dll` | 19.120.1.0 | 17.0.103.16 | Microsoft Corporation | Valid | Serialisasi TMSL | Proprietary Microsoft |
| `Microsoft.AnalysisServices.SPClient.Interfaces.dll` | 19.120.1.0 | 17.0.103.16 | Microsoft Corporation | Valid | Antarmuka SharePoint | Proprietary Microsoft |
| `Microsoft.Identity.Client.dll` (MSAL.NET) | 4.83.3 | 4.83.3.0 | Microsoft Corporation | Valid | Autentikasi | MIT |
| `Microsoft.Identity.Client.Broker.dll` | 4.83.3 | 4.83.3.0 | Microsoft Corporation | Valid | Broker autentikasi | MIT |
| `Microsoft.Identity.Client.NativeInterop.dll` | 0.20.4 | 0.20.4.0 | Microsoft.Identity.Client.NativeInterop | Valid, `CN=Microsoft Corporation` | Interop native MSAL | MIT |
| `Microsoft.IdentityModel.Abstractions.dll` | 8.16.0 | 8.16.0.26043 | Microsoft Corporation | Valid | Abstraksi token | MIT |
| `Newtonsoft.Json.dll` | 13.0.3 | 13.0.3.27908 | Newtonsoft | Valid, `CN=Microsoft Windows` (penandatanganan NuGet) | Serialisasi JSON | MIT |
| `System.*.dll` (11 berkas) | beragam | beragam | Microsoft Corporation / .NET | Valid | Dependensi .NET | MIT |
| `msalruntime*.dll` (3 berkas) | tidak ada metadata versi | — | Microsoft Corporation | Valid, `CN=Microsoft Corporation` | Runtime native MSAL | MIT menurut paket `Microsoft.Identity.Client.NativeInterop`; teks lisensi **BELUM DIVERIFIKASI** |

Catatan:

- `ProductVersion` dan `FileVersion` berbeda. Dokumen dan kode menyebut
  **19.120.1.0** (ProductVersion); Windows menampilkan 17.0.103.16 pada properti
  berkas.
- DLL Microsoft **bukan open source**. Isi lisensi dan hak redistribusinya
  **BELUM DIVERIFIKASI**: perlu mengunduh paket NuGet resmi, membaca berkas
  lisensi di dalamnya, lalu mengutip klausulnya.
- Kecocokan hash DLL dengan paket NuGet resmi **BELUM DIVERIFIKASI**.

### 3.2 Paket Python

Versi adalah versi yang terpasang saat pemeriksaan, bukan batas minimum di
`requirements.txt`. Lisensi dibaca dari berkas lisensi di dalam paket terpasang.

| Paket | Versi terpasang | Batas di `requirements.txt` | Fungsi | Lisensi |
|---|---|---|---|---|
| `playwright` | 1.65.1 | `>=1.45` | Browser otomasi untuk screenshot | Apache-2.0 |
| `uvicorn` | 0.54.0 | `>=0.30,<1.0` | Server ASGI lokal | BSD-3-Clause |
| `fastapi` | 0.163.2 | `>=0.115,<1.0` | Kerangka API lokal | MIT |
| `pandas` | 3.1.0 | `>=2.0` | Pengolahan tabel | BSD-3-Clause |
| `python-dotenv` | 1.2.4 | `>=1.0,<2.0` | Membaca `.env` | BSD-3-Clause |
| `pythonnet` | 3.2.1 | `>=3.0` | Menghubungkan .NET dan Python | MIT |
| `openpyxl` | 3.1.5 | `>=3.1` | Menulis XLSX | MIT |
| `msal` | 1.39.0 | `>=1.28,<2.0` | Autentikasi Entra | MIT |
| `azure-identity` | 1.27.0 | `>=1.17,<2.0` | Login browser akun 365 | MIT |
| `requests` | 2.34.2 | `>=2.31,<3.0` | HTTP (hanya `core/api/transport.py`) | Apache-2.0 |
| `httpx` | 0.28.1 | `>=0.27,<1.0` | Klien HTTP uji | BSD-3-Clause |
| `jinja2` | 3.1.6 | `>=3.1` | Template TSD | BSD-3-Clause |
| `msal-extensions` | 1.3.1 | transitif (`azure-identity`) | Cache token persisten | MIT |

Dependensi build, tidak ikut sebagai kode aplikasi:

| Paket | Versi | Fungsi | Lisensi |
|---|---|---|---|
| `pyinstaller` | 6.22.3 | Membuat executable | GPL-2.0-atau-lebih-baru **dengan Bootloader Exception**; run-time hooks Apache-2.0 |

Teks lengkap lisensi pihak ketiga ada di [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

### 3.3 Aset web dan katalog aturan

| Aset | Versi/sumber | Lisensi |
|---|---|---|
| Prism (`web/vendor/prism/`) | core + DAX + JSON | MIT (Lea Verou) |
| Lucide (`web/vendor/lucide/`) | 0.468.0 | ISC; sebagian berasal dari Feather (MIT) |
| `rules/BPARules.json` | Microsoft / Tabular Editor Best Practice Analyzer | MIT |
| `rules/PBIInspector-rules.json` | PBI Inspector (NatVanG) | MIT |
| `rules/custom_visuals.json` | DataChant/PowerBI-Visuals-AppSource, 1.376 visual, dibuat 9 Desember 2026 | MIT |
| `rules/m_connectors.json` | Dokumentasi Power Query Microsoft | Dokumentasi, bukan kode |
| `templates/tsd.template.html` | Repositori terpisah `template-tsd` | **BELUM DIVERIFIKASI** |

Sumber dan tanggal penyalinan tercatat di `rules/README.md`.

### 3.4 Runtime eksternal

| Komponen | Diperoleh dari | Lisensi | Catatan |
|---|---|---|---|
| Chromium | Diunduh Playwright saat instalasi/pemakaian pertama | BSD-3-Clause dan notice tambahan | Tidak dibundel di installer |
| `powerbi-client` 2.19.1 | `cdnjs.cloudflare.com` saat capture | MIT | Dimuat runtime dari CDN, tidak disalin ke repo |
| PyInstaller bootloader | Dibundel ke executable | GPL-2.0 + Bootloader Exception | Pengecualian mengizinkan distribusi executable gabungan |

---

## 4. Ketentuan pemakaian API dan lisensi

### 4.1 Microsoft APIs Terms of Use

Sumber: [Microsoft APIs Terms of Use][terms] (versi Oktober 2025, diakses
9 Desember 2026). Halaman lama `powerbi.microsoft.com/api-terms` tidak lagi
tersedia (mengembalikan 404); dokumen yang berlaku adalah halaman tersebut.

Bagian 3(b) adalah daftar larangan ("You may NOT:"), sehingga setiap kutipan di
bawah ini adalah perbuatan yang dilarang. Teks asli:

> **3(b)(4)** "Scrape, build databases or otherwise create copies of any data
> accessed or obtained using the Microsoft APIs, except as necessary to enable
> an intended usage scenario for your Application;"

> **3(b)(5)** "Request from the Microsoft APIs more than the minimum amount of
> data, or more than the minimum permissions to the types of data, that your
> Application needs for Customers to use the intended functionality of your
> Application;"

> **3(b)(11)** "Request, use or make available any data obtained using the
> Microsoft APIs outside any permissions expressly granted by Customers in
> connection with using your Application;"

> **3(b)(14)** "Redistribute or resell, or sublicense access to, the Microsoft
> APIs, any data obtained using the Microsoft APIs, or any other Microsoft
> Offering accessed through the Microsoft APIs; or"

> **4. Security** "Your Application must use reasonable security measures to
> protect the private data of your users." … "You must have a process to
> respond to any vulnerabilities in your Application …"

> **5(c)** "implement proper retention and deletion policies, including
> deleting all data when your user abandons your Application, uninstalls your
> Application, closes its account with you, or abandons the account,"

Pemetaan ke fitur:

| Ketentuan | Fitur yang bersinggungan | Status |
|---|---|---|
| 3(b)(4) — membuat salinan/basis data | Backup (baris 13), snapshot bersama (baris 9-10), ekspor XLSX/CSV/JSON | Perlu dinilai: salinan dibuat untuk kebutuhan analisa, tetapi snapshot disimpan jangka panjang |
| 3(b)(5) — data minimum | Preview values (maks. 500 baris), Scanner API dengan `datasetSchema=False`/`datasetExpressions=False`/`getArtifactUsers=False` | Pembatasan sudah diterapkan di kode; kecukupan "minimum" **BELUM DIVERIFIKASI** |
| 3(b)(11) — di luar izin yang diberikan | Snapshot dibaca pengguna yang tidak punya akses ke workspace sumber | **Temuan**: tidak ada penyaringan per pengguna (Bagian 6 risiko 1) |
| 3(b)(14) — redistribusi | Snapshot/ekspor dibagikan ke pihak di luar organisasi | Perlu kebijakan; aplikasi tidak membatasi tujuan distribusi |
| 4 — keamanan dan proses kerentanan | Seluruh aplikasi | Prosedur pelaporan ada di `SECURITY.md` (GitHub Security Advisories); pemberitahuan kebocoran data ke Microsoft **BELUM DIVERIFIKASI** |
| 5(c) — retensi dan penghapusan | `outputs/`, `data/`, cache token | **Belum ada** mekanisme penghapusan otomatis saat pengguna berhenti memakai aplikasi |

Ketentuan 3(b)(4) dan 3(b)(11) perlu dinilai oleh pihak yang berwenang menilai
ketentuan Microsoft terhadap fitur **snapshot bersama**: program sync mengambil
metadata dengan service principal, lalu berkasnya dibaca pengguna lain. Apakah
metadata termasuk "data" dalam pengertian ketentuan itu **BELUM DIVERIFIKASI**.

### 4.2 Fabric REST, XMLA, dan Microsoft Graph

- Bagian 2(a)(2) Microsoft APIs Terms menyatakan bahwa *Accompanying Terms*
  berlaku bila ada dan telah diterima. Apakah Fabric REST API, XMLA endpoint,
  dan Microsoft Graph memiliki *Accompanying Terms* yang menggantikan sebagian
  ketentuan umum: **BELUM DIVERIFIKASI**.
- Yang perlu dibaca: Microsoft Product Terms, dokumentasi Fabric/Power BI yang
  berlaku untuk organisasi, dan syarat Microsoft Graph.
- Untuk Graph, izin aplikasi `Sites.Selected` perlu diberikan per site tujuan,
  bukan seluruh tenant.
- Bagian 2(b) mewajibkan pendaftaran aplikasi bila dokumentasi API
  mensyaratkannya. Aplikasi web memakai registrasi bawaan `azure-identity`
  tanpa `client_id` sendiri (Bagian 6 risiko 7); apakah itu memenuhi bagian
  2(b) **BELUM DIVERIFIKASI**.

### 4.3 Lisensi DLL Microsoft

- DLL Analysis Services (ADOMD, AMO/TOM) **bukan open source**.
- Isi lisensi, batas pemakaian, dan hak redistribusi: **BELUM DIVERIFIKASI**.
- Langkah yang diperlukan: unduh `Microsoft.AnalysisServices` dan
  `Microsoft.AnalysisServices.AdomdClient` versi 19.120.1 dari NuGet, baca
  berkas lisensi di dalam paket, kutip klausul yang relevan, lalu simpan
  salinannya di `THIRD_PARTY_NOTICES.md`.

### 4.4 Lisensi repositori

- Sebelum dokumen ini dibuat, repositori **tidak memiliki berkas `LICENSE`**.
  Tanpa lisensi, hak cipta berlaku secara default dan tidak ada izin eksplisit
  bagi pihak lain untuk menyalin, mengubah, atau mendistribusikan kode.
- Sejak dokumen ini, kode repositori memakai lisensi **proprietary**
  (`LICENSE`), sedangkan komponen pihak ketiga diatur di
  `THIRD_PARTY_NOTICES.md`.
- Lisensi proprietary **tidak mengubah** lisensi komponen pihak ketiga dan
  tidak memberikan hak tambahan atas DLL Microsoft.
- Keputusan pemegang hak cipta (pribadi atau badan hukum) perlu ditinjau ulang
  bila status repositori berubah, misalnya bila akan dipublikasikan sebagai
  proyek terbuka.

---

## 5. Matriks uji

Bagian ini **belum dijalankan**. Semua sel berstatus **BELUM DIVERIFIKASI**.
Pengisian dilakukan manual di tenant uji, bukan di tenant produksi.

### 5.1 Cara mengisi

1. Siapkan enam akun uji dan tiga kapasitas uji (lihat 5.2).
2. Untuk setiap kombinasi, jalankan sebelas aksi (lihat 5.3).
3. Catat pada setiap sel: `Berhasil` atau `Gagal`, pesan error yang muncul, dan
   tanggal pengujian.
4. Jangan menulis nama workspace, dataset, atau tenant asli di dokumen ini;
   gunakan penanda seperti `WS-UJI-1`.
5. Bila hasil berbeda dari harapan di Bagian 2.6, catat perbedaannya dan
   perbarui Bagian 2.6 setelah diverifikasi.

### 5.2 Akun dan kapasitas

| Kode | Akun | Peran di workspace uji |
|---|---|---|
| A | Akun tanpa peran apa pun | — |
| B | Lisensi Free | Viewer |
| C | Lisensi Free | Build saja |
| D | Lisensi Pro | Viewer |
| E | Lisensi Pro | Build |
| F | Lisensi Pro | Contributor |

| Kode | Kapasitas |
|---|---|
| K1 | Shared / Pro (tanpa kapasitas khusus) |
| K2 | Premium atau Fabric F64 ke atas |
| K3 | Fabric di bawah F64 |

### 5.3 Tabel hasil

Isi kolom `Hasil`, `Pesan error`, dan `Tanggal` untuk setiap sel.

**Akun A — tanpa peran**

| Aksi | K1 | K2 | K3 |
|---|---|---|---|
| Daftar workspace | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Daftar dataset | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Ekstraksi metadata XMLA | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Preview values | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| `getDefinition` | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Screenshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Backup | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Restore | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Refresh partisi | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Buka lineage dari snapshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Sign out lalu cek cache token | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |

**Akun B — Free, Viewer**

| Aksi | K1 | K2 | K3 |
|---|---|---|---|
| Daftar workspace | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Daftar dataset | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Ekstraksi metadata XMLA | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Preview values | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| `getDefinition` | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Screenshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Backup | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Restore | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Refresh partisi | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Buka lineage dari snapshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Sign out lalu cek cache token | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |

**Akun C — Free, Build saja**

| Aksi | K1 | K2 | K3 |
|---|---|---|---|
| Daftar workspace | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Daftar dataset | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Ekstraksi metadata XMLA | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Preview values | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| `getDefinition` | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Screenshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Backup | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Restore | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Refresh partisi | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Buka lineage dari snapshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Sign out lalu cek cache token | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |

**Akun D — Pro, Viewer**

| Aksi | K1 | K2 | K3 |
|---|---|---|---|
| Daftar workspace | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Daftar dataset | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Ekstraksi metadata XMLA | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Preview values | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| `getDefinition` | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Screenshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Backup | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Restore | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Refresh partisi | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Buka lineage dari snapshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Sign out lalu cek cache token | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |

**Akun E — Pro, Build**

| Aksi | K1 | K2 | K3 |
|---|---|---|---|
| Daftar workspace | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Daftar dataset | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Ekstraksi metadata XMLA | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Preview values | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| `getDefinition` | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Screenshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Backup | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Restore | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Refresh partisi | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Buka lineage dari snapshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Sign out lalu cek cache token | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |

**Akun F — Pro, Contributor**

| Aksi | K1 | K2 | K3 |
|---|---|---|---|
| Daftar workspace | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Daftar dataset | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Ekstraksi metadata XMLA | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Preview values | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| `getDefinition` | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Screenshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Backup | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Restore | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Refresh partisi | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Buka lineage dari snapshot | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |
| Sign out lalu cek cache token | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI | BELUM DIVERIFIKASI |

### 5.4 Uji tambahan yang tidak bergantung peran

| Uji | Harapan | Hasil |
|---|---|---|
| Baca snapshot sebagai akun tanpa peran di workspace sumber | Metadata workspace itu tetap tampil | BELUM DIVERIFIKASI |
| `Sign out` lalu periksa `%LOCALAPPDATA%\.IdentityService\bi-tools.nocae` | Berkas terhapus | BELUM DIVERIFIKASI |
| Login ulang setelah `Sign out` tanpa memasukkan kredensial | Kredensial diminta kembali | BELUM DIVERIFIKASI |
| Jalankan capture saat CDN tidak dapat diakses | Capture gagal dengan pesan jelas | BELUM DIVERIFIKASI |
| Buka `outputs/` sebagai akun Windows lain | Berkas dapat dibaca | BELUM DIVERIFIKASI |

---

## 6. Risiko yang belum ditutup

Setiap risiko menyebut dampak, bukti, dan rencana. Status "terbuka" berarti
belum ada perbaikan di kode.

| # | Risiko | Dampak | Bukti | Rencana | Status |
|---|---|---|---|---|---|
| 1 | Snapshot bersama tidak menyaring per pengguna | Penerima akses folder SharePoint melihat metadata workspace yang bukan haknya | `server/shared_db.py`, `core/lineage_service.py` (tidak ada filter identitas) | Batasi izin folder per tim; pertimbangkan snapshot per workspace atau penyaringan saat baca | Terbuka |
| 2 | `Sign out` tidak menghapus cache token persisten | Pengguna mengira sudah keluar, tetapi refresh token masih ada dan dapat dipakai proses berikutnya | `core/auth.py:266-272`; berkas `%LOCALAPPDATA%\.IdentityService\bi-tools.nocae` | `clear_token_cache()` menghapus `.nocae`/`.cae`/`.lockfile` saat sign-out; `reset_user_session()` tetap mempertahankannya | Selesai |
| 3 | Token persisten di disk, sedangkan README menyatakan hanya di memori | Ekspektasi pengguna dan auditor tidak sesuai kenyataan | `core/auth.py:217-224` vs `README.md:106`, `AGENTS.md:326` | Dokumentasi dikoreksi dan sign-out kini menghapus cache | Selesai |
| 4 | Aset capture dimuat dari CDN eksternal | Capture bergantung pada ketersediaan dan integritas `cdnjs.cloudflare.com`; ada permintaan keluar saat capture | `core/pbi_capture/capture.py:83` | Salin `powerbi-client` ke `web/vendor/` dan sajikan lokal | Terbuka |
| 5 | Screenshot dan preview memuat nilai data | Berkas HTML/PNG dan tampilan browser memuat angka report | `core/pbi_capture/capture.py`, `core/analysis_query.py` | Dokumentasikan; terapkan kebijakan retensi `outputs/`; pertimbangkan mode tanpa nilai | Terbuka |
| 6 | `outputs/` dan `data/` tidak dienkripsi | Siapa pun dengan akses folder dapat membaca definisi dan metadata | `core/paths.py` | Gunakan folder dengan izin ketat; pertimbangkan enkripsi disk | Terbuka |
| 7 | Web memakai app registration bawaan `azure-identity` | Persetujuan dan branding bergantung pada aplikasi pihak pertama Microsoft, bukan aplikasi organisasi | `core/auth.py::UserSession.credential` (tanpa `client_id`) | Daftarkan app registration organisasi bila kebijakan menuntut | Terbuka |
| 8 | Service principal melewati RLS | CLI/sync membaca metadata dan definisi tanpa penyaringan RLS | `core/auth.py::ServicePrincipal`; dokumentasi XMLA | Batasi akses SP; dokumentasikan pada pengguna CLI | Terbuka |
| 9 | Belum ada `THIRD_PARTY_NOTICES` dan `LICENSE` | Kewajiban notice lisensi tidak terpenuhi; status hak cipta ambigu | Tidak ada berkas sebelum PR ini | Berkas ditambahkan di PR ini | Selesai |
| 10 | Lisensi DLL Microsoft belum diverifikasi | Distribusi ulang DLL bisa melanggar ketentuan Microsoft | `libs/*.dll` | Baca lisensi NuGet resmi, kutip, dan simpan | Terbuka |
| 11 | Cache token memakai lokasi default bersama alat lain | Berkas cache berada di folder yang sama dengan alat Microsoft lain | `%LOCALAPPDATA%\.IdentityService\` | Nama cache sudah dipisah (`bi-tools`); pertimbangkan lokasi khusus aplikasi | Terbuka (rendah) |
| 12 | Restore menimpa definisi tanpa pembatalan | Kesalahan restore tidak dapat diurungkan dari aplikasi | `core/restore.py` | Wajibkan backup sebelum restore; dokumentasikan prosedur rollback | Terbuka |
| 13 | Tidak ada kebijakan retensi dan penghapusan | Data di `outputs/`, `data/`, dan cache token bertahan setelah pengguna berhenti memakai aplikasi; bertentangan dengan Microsoft APIs Terms bagian 5(c) | Tidak ada kode yang menghapus data berdasarkan masa simpan atau status pengguna | Tetapkan masa simpan, sediakan perintah pembersihan, dokumentasikan di README | Terbuka |
| 14 | Tidak ada proses pelaporan kerentanan dan kebocoran data | Microsoft APIs Terms bagian 4 mewajibkan proses tersebut | Tidak ditemukan `SECURITY.md` atau kontak pelaporan | `SECURITY.md` ditambahkan; pelaporan memakai GitHub Security Advisories yang sudah diaktifkan | Selesai |

---

## Lampiran A — Peta kode

| Topik | Berkas dan fungsi |
|---|---|
| Login akun 365, cache token | `core/auth.py::UserSession` |
| Service principal | `core/auth.py::ServicePrincipal` |
| Transport HTTP tunggal | `core/api/transport.py::Transport` |
| Fabric `getDefinition`/`updateDefinition` | `core/fabric_api.py::FabricReportClient` |
| REST member dan Scanner | `core/lineage_api.py`, `sync/admin_api.py` |
| XMLA/ADOMD | `core/xmla_client.py`, `core/model.py`, `core/column_stats.py` |
| TOM/TMSL (tulis partisi) | `core/tom_client.py` |
| Preview nilai | `core/analysis_query.py` |
| Screenshot | `core/pbi_capture/` |
| Backup/restore | `core/backup.py`, `core/restore.py` |
| Unggah snapshot | `sync/graph.py` |
| Keamanan server lokal | `server/security.py` |
| Lokasi runtime | `core/paths.py` |
| Cek pembaruan | `core/update_check.py` |

## Lampiran B — Istilah

| Istilah | Arti |
|---|---|
| ADOMD | Pustaka .NET untuk mengirim query ke model Analysis Services |
| DMV | Dynamic Management View: tabel status internal model |
| TOM | Tabular Object Model: objek .NET untuk membaca/mengubah model |
| TMSL | Tabular Model Scripting Language: perintah JSON untuk model |
| DAX | Bahasa ekspresi measure dan calculated column |
| M / Power Query | Bahasa transformasi data pada partisi |
| RLS / OLS | Row/object level security: pembatasan baris atau objek per role |
| PBIR | Format definisi report Power BI (satu berkas per objek) |
| Embed token | Token sementara untuk menampilkan report di halaman lain |
| Scanner API | API admin untuk mengambil metadata banyak workspace sekaligus |

[xmla]: https://learn.microsoft.com/en-us/fabric/enterprise/powerbi/service-premium-connect-tools
[perm]: https://learn.microsoft.com/en-us/power-bi/connect-data/service-datasets-permissions
[defm]: https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/get-semantic-model-definition
[defr]: https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition
[scan]: https://learn.microsoft.com/en-us/rest/api/power-bi/admin/workspace-info-post-workspace-info
[terms]: https://learn.microsoft.com/en-us/legal/microsoft-apis/terms-of-use
