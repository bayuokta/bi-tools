# Peta Web BI Tools

Dokumen ini adalah **peta navigasi**, bukan dokumentasi API. Tujuannya agar
pekerjaan pada UI web tidak perlu membaca seluruh file JS.

## Cara memakai peta ini

1. Baca file ini dulu.
2. Cari nama fungsi dengan `grep` (posisi baris berubah; jangan bergantung
   pada nomor baris di dokumen ini).
3. Baca hanya jendela kecil di sekitar fungsi tersebut (`read` dengan
   `offset`/`limit`), bukan seluruh file.
4. Untuk tugas yang menyentuh banyak view, pertimbangkan subagent `explore`
   agar konteks utama tetap ringkas.

## Struktur file

| Path | Isi |
|---|---|
| `web\index.html` | Seluruh markup view, dialog, tooltip, dan id DOM. Tanpa logika bisnis. |
| `web\styles.css` | Semua gaya: combo, tabel analisa, kanvas lineage, dialog. |
| `web\api.js` | Klien HTTP (`window.BIToolsApi`). Satu-satunya jalur aksi dari UI. |
| `web\app.js` | Entry module. Impor core + view, `init()`, `bootstrap()`, event wiring. |
| `web\js\core\state.js` | Objek `state` global + `store` localStorage. |
| `web\js\core\dom.js` | `$`, `$$`, `escapeHtml`. |
| `web\js\core\format.js` | `decimalText`, `fmtInt`, `sizeText`, `fileMeta`. |
| `web\js\core\combo.js` | Komponen combo: enhance select, popup, pencarian, set/get options. |
| `web\js\core\highlight.js` | Prism DAX/JSON + grammar TMDL lexical; `highlightCode`, `highlightLine`, `compareLanguage`. |
| `web\js\core\icons.js` | `icon(name, className, strokeWidth)` yang membangun `<svg><use href="#i-...">`. |
| `web\vendor\prism\` | Prism 1.29 core + DAX + JSON + LICENSE, vendored lokal (tanpa CDN). |
| `web\vendor\lucide\` | Lucide 0.468.0 (ISC): `icons.json` + LICENSE untuk sprite ikon; tidak dimuat saat runtime. |
| `web\js\core\api.js` | `api()`/`apiReady()` untuk `window.BIToolsApi`. |
| `web\js\core\ui.js` | `toast()`, `setChip()`. |
| `web\js\core\jobs.js` | `addLog`, `startJob`, `reportError`, console job, SSE + polling; hook `configureJobs` (`inspectTsd`, reload settings). |
| `web\js\core\nav.js` | `showView`, `applyWorkflowPhases`, `tsdAvailable`; hook `configureNav` untuk loader halaman. |
| `web\js\core\files.js` | `loadOutputs`, `openFolderPicker`, `parentDir`; hook `configureFiles` untuk penjelajah folder. |
| `web\js\views\analysis.js` | Logika halaman Analisa (payload, tabel, menu, detail, lineage, health, best practice, relationships, roles) dan pintu masuk ekspor view. |
| `web\js\views\analysis-shared.js` | Konstanta, label, dan helper bersama halaman Analisa (ikon, tab, status, payload, preferensi, sort). Tanpa impor ke modul analisa lain. |
| `web\js\views\analysis-rows.js` | Pembangun baris/grup tabel semua tab Analisa (All results, Tables, Report results, Relationships, DAX, M, Unloaded, Health, Best practice, Roles). Tanpa merender DOM. |
| `web\js\views\analysis-menu.js` | Menu konteks tabel Analisa: daftar item, submenu bertingkat, posisi popup, buka/tutup. Tanpa menjalankan aksi. |
| `web\js\views\analysis-graph.js` | Kanvas Relationships: layout pohon per kolom, lane routing, kartu tabel, zoom, drag kartu/kanvas. |
| `web\js\views\analysis-table.js` | Tabel hasil Analisa: ringkasan, header, render baris semua tab, kartu statistik, sinkronisasi tab/sort, detail report lazy. |
| `web\js\views\analysis-lineage-dialog.js` | Dialog lineage: muat graph, render artifact/grup/kartu/edge, outline, zoom/pan/drag, sorot, re-root, ekspor SVG/PNG. |
| `web\js\views\analysis-details.js` | Dialog detail item/tabel/relationship/report/visual/bookmark, raw metadata, preview nilai, TMSL model. |
| `web\js\views\analysis-export.js` | Ekspor halaman Analisa: lineage, dependensi, objek JSON/XLSX, uses, seluruh tab, Mermaid. |
| `web\js\views\compare.js` | Halaman Compare model: picker sumber/target, job compare read-only, tree hasil, detail TMDL/TMSL persis, options dialog, validate/export/script. |
| `web\js\views\metadata-tsd.js` | Ekstraksi metadata + TSD: instance, workspace, picker, batch, payload, render TSD, capture/cache, sidecar, preview. |
| `web\js\views\partitions-lineage.js` | Halaman Partisi dan Lineage SQLite: inventory/refresh, tabel partisi, pencarian, grafik lineage, ekspor. |
| `web\js\views\backup.js` | Halaman **Backup and Restore**: tab Backup (multi-select model/report) dan Restore (pilih ZIP, validasi, create/overwrite). |
| `web\ARCHITECTURE.md` | Dokumen ini. |

Server melayani seluruh folder `web\` lewat `StaticFiles`; PyInstaller menyalin
folder `web\` apa adanya (`ASSET_DIRS`). Menambah subfolder **tidak** memerlukan
perubahan `server\app.py` atau `packaging\bi_tools.spec`.

## Ikon

- Semua ikon UI berasal dari **satu sprite Lucide** di awal `<body>` `web\index.html`
  (`<!-- lucide:sprite:begin -->` … `<!-- lucide:sprite:end -->`, satu
  `<symbol id="i-<nama>">` per ikon). Geometri asli juga tersimpan di
  `web\vendor\lucide\icons.json` (versi dipin, ISC).
- Markup statis memakai `<svg class="od-icon" …><use href="#i-table"></use></svg>`.
  Kode JS memakai `icon("table", "row-ico", 1.6)` dari `web\js\core\icons.js`.
- Nama semantik di view dipertahankan (`ANALYSIS_ICONS.column`,
  `MENU_ICONS.copy`, `TYPE_ICONS.Measure`, `NODE_ICON_IDS.db`); yang berubah hanya
  nama ikon Lucide di dalamnya.
- `stroke`/`fill` tetap `currentColor` + `fill="none"` di elemen `<svg>`, sehingga
  tema dan warna baris berlaku otomatis. Jangan menaruh `stroke`/`fill` di `<symbol>`.
- Jangan menambah path SVG inline baru di `index.html` atau view. Pengecualian:
  kanvas grafik (`relGraphSvg`, `lineageSvg`, `analysisLineageSvg`) dan dokumen SVG
  hasil ekspor lineage, yang memang menggambar sendiri.
- `tests\test_web_icons.py` menjaga agar semua `#i-…` teresolusi, sprite sama dengan
  manifest, tidak ada ikon yatim, dan tidak ada sumber ikon eksternal/CDN.
  `web\vendor\lucide\README.md` memuat cara regenerasi. Daftar ikon, lokasi tiap
  pemakaian, dan langkah mengganti secara manual ada di `web\ICONS.md`.

## Titik masuk

- `app.js` adalah **ES module** (`<script type="module" src="app.js">`).
  `api.js` tetap classic script sehingga dieksekusi lebih dulu.
- `init()` (bagian bawah `app.js`): memasang event listener, memanggil
  `initComboEvents()`, `enhanceAllSelects()`, `applyTheme()`,
  `applyMotion()`, `setSource()`, lalu `renderLog()` dan `analysisRender()`.
- `bootstrap()`: memuat system/settings/catalog/outputs/instances/workspaces,
  state TSD, analisa, partisi, dan lineage.
- `showView(name)`: menampilkan `#view-<name>`, mengatur `aria-current`,
  `applyWorkflowPhases()`, lalu memuat state lineage/partisi/compare/backup bila perlu.

## Peta `app.js` (core, preferensi, event wiring)

Cari dengan `grep "function <nama>("`.

### Kerangka dan preferensi

`showView`, `applyWorkflowPhases`, `scrollToPhase`, `setSource`,
`applyTheme`,
`applyMotion`, `applySidebar`, `showSettingsTab`, `savePreference`,
`loadSystem`, `loadSettings`, `renderSettings`, `loadUpdateCheck`,
`renderUpdateState`, `loadCatalogStatus`,
`renderCatalogStatus`, `loadOutputs`, `renderOutputs`, `openOutput`,
`revealOutputFolder`.

### Job, log, toast, berkas

`toast`, `addLog`, `renderLog`, `setConsole`, `logLine`, `reportError`,
`finishJob`, `pollJob`, `startJob`, `setChip`, `api`, `apiReady`,
`pendingFeature`, `parentDir`, `browseRow`, `renderBrowse`, `browseFolder`,
`openFolderPicker`, `openFilePicker`.

Catatan: `finishJob` memanggil `inspectTsd`, `loadCatalogStatus`, dan
`loadSettings`; helper lintas modul diimpor langsung dari `js/core/api.js`,
`ui.js`, `jobs.js`, `nav.js`, dan `files.js`.

## Peta `js\views\metadata-tsd.js`

Ekstraksi: `loadInstances`, `renderModelAvailability`, `loadWorkspaces`,
`loadModelContents`, `loadReportContents`, `applyReportDefaults`, `refreshPbix`,
`batchReports`, `batchSelectedIds`, `batchDatasetIds`, `renderBatchHint`,
`renderBatchReports`, `setBatchMode`, `buildMetadataPayload`,
`renderExtractResult`, `startExtractProgress`, `runExtraction`, `runAll`,
`renderPipelineResult`, `screenshotTarget`, `renderScreenshotTarget`,
`canRunAll`, `hasReportWorkbook`, `renderRunAction`, `autoFillReportName`.

TSD: `tsdPayload`, `markChecklist`, `renderTsdState`, `loadTsdState`,
`inspectTsd`, `scheduleTsdInspect`, `startTsdProgress`, `renderTsdResult`,
`runTsd`, `captureTsdScreenshots`, `clearTsdCache`, `openTsdDocument`,
`openTsdFolder`, `loadTsdManual`, `saveTsdManualFile`, `tsdManualPath`,
`openJsonDialog`, `saveJsonDialog`.

`runExtraction()` membuat workbook saja; `runAll()` menjalankan
`POST /api/tsd/run-all` (extraction + TSD + screenshot) untuk satu report dan
otomatis jatuh ke `runExtraction()` untuk batch/model-only. Tombol
`#runExtract` memanggil `runAll`; `#runTsd` hanya untuk render ulang. Screenshot
tidak punya picker sendiri: `tsdPayload()` menurunkan `workspace_id`/`report_id`
dari combo `reportWorkspace`/`serviceReport` lewat `screenshotTarget()`.

Modul ini memanggil helper UI lintas view lewat impor langsung dari
`js/core/api.js`, `ui.js`, `jobs.js`, `nav.js`, dan `files.js`; tidak ada lagi
objek `app` global.

## Peta `js\views\partitions-lineage.js`

Partisi: `partitionLoadState`, `partitionLoadDatasets`, `partitionLoadInventory`,
`partitionApply`, `partitionRender`, `partitionGroups`, `partitionGroupSummary`,
`partitionGroupRow`, `partitionItemRow`, `partitionToggleTable`,
`partitionSelectTable`, `partitionSetAllOpen`, `partitionToggleAll`,
`partitionOpenConfirm`, `partitionConfirmProcess`, `partitionCloseDialog`.

Lineage SQLite: `lineageLoadState`, `lineageSearch`, `lineageOpen`,
`lineageSelectNode`, `lineageRenderGraph`, `lineageRenderDetail`,
`lineageLayout`, `lineageVisibleNodes`, `lineageSvgDocument`,
`lineageExport`, `lineageExportImage`, `lineageZoomBy`, `lineageApplyZoom`,
`lineageSetDirection`, `lineageSetDepth`, `setLineageZoom`.

Helper node bersama: `clipLabel`, `lineageTypeName`, `nodeHue`,
`nodeIconMarkup`, `nodeTypeLabel`.

## Peta `app.js` — pengaturan

`renderSettings`, `showSettingsTab`, `savePreference`, `testToken`,
sign-in/sign-out (`/api/settings/sign-in`, `/api/settings/sign-out`),
snapshot sumber/unduh (`/api/settings/shared-db`, `/api/settings/snapshot/download`).
Job admin `syncCatalog`/`runScan` tetap ada untuk mode service/uji.

## Peta `js\views\backup.js`

Tab: `backupShowTab`. Backup: `backupLoadState`, `backupLoadItems`,
`backupPayload`, `runBackup`, `backupOpenFolder`, `initBackupEvents`; render
internal `backupRenderScope`, `backupRenderFiles`, `backupRenderResult`,
`backupRenderHistory`, `backupApplyState`.

- Item dipilih lewat dua **multi-select combo** (`#bakModelTrigger`,
  `#bakReportTrigger`) dengan popup bersama `#bakMultiPopup` (search, centang,
  pilih semua/kosongkan). Bukan daftar checkbox per baris.
- Job memakai `app.startJob` ke `/api/backup/run`; hasil per item dari
  `snapshot.result`.
- Riwayat dibaca dari `manifest.json` di folder tujuan.

Restore: `runRestore`, `restoreLoadTargets`, `restoreRenderFiles`,
`restoreRenderTargets`, `restoreRenderResult`.

- File berasal dari daftar ZIP manifest; workspace tujuan dari katalog.
- Saat **Overwrite** dicentang, combo item tujuan muncul (model atau report
  sesuai jenis ZIP). Konfirmasi `window.confirm` wajib sebelum menulis.
- Job memakai `app.startJob` ke `/api/backup/restore/run`.

## Peta `js\views\compare.js`

- Picker: `compareLoadState`, `fillCompareSide`, `loadCompareDatasets`, `setCompareType`, `comparePayload`, `validateCompareForm`.
- Options: `DEFAULT_OPTIONS`, `loadOptions`, `saveOptions`, `syncOptionControls`, `readOptionControls`, `openOptionsDialog`, `closeOptionsDialog`.
- Job: `runCompare` (`startJob` `/api/compare/run`), `applyCompareResult`.
- Render: `renderCompare`, `renderCompareMetrics`, `compareGroups`, `treeRow`, `renderCompareTable`, `renderCompareDetail`, `renderCompareDiff`, `renderDiffPane`.
- Aksi: `selectCompareRow`, `validateCompare`, `exportCompare`, `generateCompareScript`, `initCompareEvents`.
- Halaman read-only; `#cmpApply` selalu disabled.
- Definisi yang ditampilkan adalah output TOM/TMDL atau TMSL persis; JS tidak menyusun/menebak definisi.
- Diff pane memakai `.diff-code` tinggi `clamp(320px,45vh,620px)` dan highlight per baris (TMDL atau JSON/TMSL). Baris sejajar: `is-source` hijau, `is-target` merah, `is-spacer` hatch selebar panel dengan border blok (`is-block-start`/`is-block-end`), `diff-token` untuk perubahan intra-baris; semua baris memakai tinggi `1.65em` agar tidak bergeser, dan scroll kedua pane disinkronkan.

## Peta `js\views\analysis.js`

File ini tinggal ~750 baris orkestrasi; tetap **jangan dibaca penuh**. Cari anchor
dengan `grep`, lalu baca jendela kecil.

Pemecahan bertahap (P3.2) memakai lapisan bawah ke atas: `analysis-shared.js`
(konstanta/helper) -> `analysis-rows.js` (baris tabel) -> `analysis-menu.js`
(markup menu) -> `analysis.js` (orkestrasi, tabel, detail, dialog, ekspor).
`analysis.js` tetap menjadi pintu masuk dan me-re-export ekspor modul anak,
sehingga `app.js` stabil.

- `analysis-shared.js`: konstanta dan helper bersama (ikon, label tab/status,
  `analysisPayload`, preferensi, `analysisFmtBytes`, `tStatus`,
  `analysisStatusChip`, pencarian item, `analysisSortItems`, `analysisNote`).
  Jangan mengimpor modul `analysis-*.js` lain dari file itu agar tidak ada
  siklus; `tests\test_architecture.py` menjaganya.
- `analysis-rows.js`: `analysisFlatRows`, `analysisTreeView`, baris per tab
  (Relationships, DAX, M, Unloaded, Health, Best practice, Roles),
  `analysisReportPageRows`/`VisualRows`/`FilterRows`, dan lookup
  `analysisTableInfo`. Hanya boleh mengimpor `js\core\*` dan
  `analysis-shared.js`. `analysisReportRows` (pohon report yang memuat detail
  lazy) masih di `analysis.js`.
- `analysis-menu.js`: `analysisMenuEntries`, `analysisSubmenuEntries`, markup
  popup, `analysisOpenMenu`/`analysisCloseMenu`, dan `copyTextValue`. Hanya
  boleh mengimpor `js\core\*`, `analysis-shared.js`, dan `analysis-rows.js`;
  aksi menu tetap di `analysisRunMenuAction` (`analysis.js`).
- `analysis-graph.js`: kanvas Relationships (`analysisRenderGraph`,
  `analysisRelTreeLayout`, `analysisRelRoutePath`, `analysisLane*`,
  `analysisPairCard`, `analysisGraphSide`, zoom, drag kartu). Hanya boleh
  mengimpor `js\core\*`, `analysis-shared.js`, dan `analysis-rows.js`.
- `analysis-table.js`: `analysisHead`/`analysisBody`/`analysisRender`,
  `analysisApply`, `analysisSetTab`/`analysisSetSort`,
  `applyAnalysisCellTitles`, pohon `analysisReportRows` +
  `analysisLoadReportDetail`, dan kartu ringkasan. Boleh mengimpor modul
  baris, menu, dan kanvas.
- `analysis-lineage-dialog.js`: seluruh `analysisLineage*` + `analysisLoadLineage`
  + `analysisExportLineageImage` (60 deklarasi). Hanya boleh mengimpor
  `js\core\*` dan `analysis-shared.js`; tata letak tetap dari server.
- `analysis-details.js`: dialog detail kolom/measure/function/hierarchy/tabel,
  raw metadata, preview nilai, info report/halaman/bookmark/visual,
  relationship, TMSL model, dan `analysisHealthOpen` (50 deklarasi).
- `analysis-export.js`: `analysisExport`, `analysisExportLineage`,
  `analysisExportDependencies`, `analysisExportObject`, `analysisExportUses`,
  `analysisCopyMermaid`.
- `analysis.js`: tinggal controller (`analysisLoad`, `analysisLoadDatasets`,
  `analysisRunMenuAction`, `analysisRun`, `analysisStop`, `analysisSet*`).

- Konstanta: `ANALYSIS_CHEVRON`, `ANALYSIS_ICONS`, `MENU_ICONS`,
  `LINEAGE_KIND_LABELS`, `LINEAGE_KIND_ICONS`, `LINEAGE_CATEGORIES`,
  `LINEAGE_ORIGIN_LABELS`, `DETAIL_GROUPS`, `USAGE_FLAG_LABELS`,
  `UNSUPPORTED_LABELS`, `ANALYSIS_TABS`, `ANALYSIS_STATUS_ORDER`,
  `ANALYSIS_STATUS_LABELS`, `HEALTH_RULES`, `HEALTH_RULE_HELP`,
  `BP_STATUS_LABELS`, `REL_NODE_*`, `REL_LANE_STEPS`.
- Payload/preferensi: `analysisPayload`, `analysisFmtBytes`, `tStatus`,
  `analysisStatusChip`, `analysisReportUrl`, `analysisCoverageSuffix`,
  `analysisTabConfig`, `analysisApplyPrefs`, `analysisSyncReportOptions`,
  `analysisSavePrefs`, `analysisLoad`, `analysisLoadDatasets`, `analysisNote`,
  `analysisApply`, `analysisApplyTabTools`, `analysisRun`, `analysisStop`.
- Menu dan detail: `analysisMenuEntries`, `analysisMenuMarkup`,
  `analysisSubmenuEntries`, `analysisSubmenuMarkup`, `analysisOpenMenu`,
  `analysisOpenSubmenu`, `analysisOpenSubmenu2`, `analysisCloseSubmenu`,
  `analysisCloseSubmenu2`, `analysisCloseMenu`, `analysisRunMenuAction`,
  `copyTextValue`, `analysisOpenTableDetails`, `analysisOpenModelDetails`,
  `analysisOpenModelTmsl`, `analysisShowTable`, `analysisExportLineage`,
  `analysisExportDependencies`, `analysisExportObject`, `analysisExportUses`,
  `analysisOpenTableMExpression`, `analysisOpenTableArtifacts`,
  `analysisOpenMdxOptions`.
- Menu function/hierarchy memakai submenu bertingkat (`#analysisSubmenu`,
  `#analysisSubmenu2`); `Model details` memanggil job TMSL dari Fabric API,
  bukan TOM.
- Lineage dialog: `analysisLineageSvgPalette`, `analysisLineageSvgDocument`,
  `analysisLineagePngData`, `analysisLineageFetchGraph`,
  `analysisExportLineageImage`, `analysisLineageMermaid`, `analysisOpenDetails`,
  `analysisOpenItemDetails`, `analysisLoadLineage`, `analysisLineageRender`,
  `analysisLineageRenderM`, `analysisLineageCardText`,
  `analysisLineageNodeMarkup`, `analysisLineageOutlineMarkup`,
  `analysisLineageEdgePath`, `analysisLineageEdgeRoutes`,
  `analysisLineageDragTarget`, `analysisLineageMoveItems`,
  `analysisLineageApplySelection`, `analysisLineageSelect`,
  `analysisLineageReroot`, `analysisLineageApplySearch`.
- Tabel dan baris: `analysisTableSummary`, `analysisStatusCell`,
  `analysisTreeGroups`, `analysisChildGroups`, `analysisFlatRows`,
  `analysisTreeView`, `analysisFilteredRelationships`,
  `analysisRelationshipRows`, `analysisReportRows`, `analysisReportPageRows`,
  `analysisReportVisualRows`, `analysisReportFilterRows`,
  `analysisReportVisualName`, `analysisReportFieldRows`, `analysisDaxRows`,
  `analysisMRows`, `analysisHealthRows`, `analysisBestPracticeRows`,
  `analysisSortItems`, `analysisRoleRows`, `analysisHead`, `analysisBody`,
  `analysisRender`. `analysisFlatRows` menyertakan `state.analysis.functions`
  (user-defined function) dengan Type `User-defined function` beserta menu
  konteks; pemanggil ditampilkan sebagai grup `Used in artifacts`.
- Tab `Tables` memakai 11 kolom (`Name | Type | Table | Source | Data type |
  Size | Status | # used | Has error | Mode | Partitions`) dan mengurutkan tabel
  ukuran terbesar. Baris anak berasal dari payload `tables[].children`
  (`build_table_groups`): 8 grup reference export template. `analysisChildGroups`
  dipanggil dengan `{statusChip, menus}` untuk tab ini, sedangkan All results
  memakai perilaku lama (tanpa chip/menu anak).
- Tab `Report results` memakai 9 kolom (`Name | Type | Source | Visuals |
  Broken visuals | Views | Pages | Theme | Practice score`) dan pohon report →
  page/report filter → visual/page filter → nested visual/visual filter →
  field. `analysisReportPageRows`/`analysisReportVisualRows`/
  `analysisReportFilterRows` merender payload `reportDetail.pages[].visuals`
  (flat dengan `parent_id`) + `report_filters`; tidak ada label grup
  `Pages`/`Visuals`. `Visuals` report/page memakai `container_count`, dan
  `Practice score` memakai skor PBI Inspector dari payload report.
- Tab `Relationships` (table view) memakai 10 kolom `Name | ID | Is active |
  Cross filter | Cardinality | Status | Auto created | DAX uses | From column |
  To column`, urut Name secara default. Nilainya berasal dari
  `core/relationship_export.relationship_row` (`label` ASCII, `relationship_id`
  GUID, `cardinality`, `auto`, `used`).
- Ekspor: `analysisExportState`/`analysisExport` mengizinkan tab `all`,
  `tables`, `report`, dan `relationships`. Label tombol menjadi **Export
  tables** / **Export reports** / **Export relationships** dan memanggil
  `POST /api/analysis/export` dengan tab masing-masing.
- Health/best practice: `analysisHealthRuleLabel`, `analysisHealthRulesMarkup`,
  `analysisPracticeTitle`, `analysisHealthDetail`, `analysisHealthOpen`,
  `analysisBestPracticeIcon`, `analysisBestPracticeSeverity`,
  `analysisBpRulesMarkup`, `analysisOpenBpRules`.
- Relationships: `analysisRelPairs`, `analysisRelTreeLayout`,
  `analysisRelRoutePath`, `analysisLaneClear`, `analysisRelRender`,
  `analysisRelZoomBy`, `analysisRelApplyZoom`, `analysisRelSelect`.
  Cari varian lain dengan `grep "analysisRel"`.

## State (`js/core/state.js`)

Satu objek `state` dimutasi in-place. Kelompok penting:

- Preferensi/kerangka: `view`, `theme`, `language`, `motion`, `sidebarCollapsed`,
  `source`, `ready`, `applying`, `settings`, `system`, `updateInfo`,
  `updateChecked`, `updateLoading`, `outputs`, `logs`.
- Job: `jobId`, `jobStream`, `jobPending`, `jobLogCount`, `lastJob`.
- Ekstraksi: `instances`, `workspaces`, `reports`, `datasets`, `pbix`,
  `endpoint`, `batchMode`, `batchSelected`, `extractReady`.
- TSD: `tsd`, `tsdLoaded`, `tsdManual`, `tsdManualCustom`, `tsdLastResult`,
  `tsdOutputPath`, `tsdTimer`, `tsdInspectTimer`, `tsdReady`, `metaStep`.
- Analisa: `analysis`, `analysisTab`, `analysisSort`, `analysisSortDesc`,
  `analysisOpen`, `analysisSettings`, `analysisTarget`, `reportDetail`.
- Lineage dialog: `analysisLineage*` (`Target`, `Direction`, `View`,
  `OutlineMode`, `Category`, `Zoom`, `Drag`, `Highlight`).
- Detail/menu: `analysisMenuTarget`, `analysisSubmenuTarget`, `analysisItem*`,
  `analysisRaw*`.
- Relationships: `relView`, `relSelected`, `relZoom`, `relPanX`, `relPanY`,
  `relDrag`, `relGraphBaseWidth`, `relGraphBaseHeight`.
- Lineage SQLite: `lineageData`, `lineageGraph`, `lineageNodesLive`,
  `lineageHasDb`, `lineageQuery`, `lineageZoom`, `lineagePanX`, `lineagePanY`,
  `lineageNodeType`, `lineageLayout`.
- Partisi: `partitions`, `partitionLoaded`, `partitionSelected`,
  `partitionOpen`, `partitionRunning`, `partitionStateLoaded`.
- Picker: `pickDir`, `pickFile`, `pickKind`, `pickExt`, `pickCallback`.

## Konvensi DOM

- View: `#view-ekstraksi`, `#view-analisa`, `#view-partisi`,
  `#view-pengaturan`, `#view-lineage`; navigasi `data-view`.
- Alur TSD: `#metaSteps` (fase `extract`/`shots`/`document`), `#tsdLock`,
  `#runExtractLabel`, dan `#shotTarget`. Tidak ada `#view-tsd`,
  `#goTsd`, `#doneToTsd`, atau `#backToExtract`.
- Combo: `<select>` asli disembunyikan (`.combo-native`), tombol
  `.combo-button`, popup bersama `#comboPopup` + `#comboSearch` + `#comboList`.
- Analisa: tabel `#analyzeTable`, tab `data-tab`, baris membawa
  `data-item-kind`/`data-item-table`/`data-item-name`; menu `#analysisMenu`.
- Lineage dialog: semua id berawalan `analysisLineage*` (mis.
  `#analysisLineageDialog`, `#analysisLineageCanvasWrap`) agar tidak bentrok
  dengan halaman Lineage.
- Halaman Lineage: id `#lineage*`; kanvas SVG dan detail node.
- Dialog berkas: `#folderDialog`, `#folderPathInput`, `#chooseFolder`.

## Bahasa

- Antarmuka **English-only**: tidak ada kamus, pemilih bahasa, `t()`, atau `tr()`.
- Tulis teks UI langsung dalam Bahasa Inggris di `index.html`, `app.js`, dan
  modul `js/**`.
- Nilai status verdict dan label data memakai Bahasa Inggris (`Unused`, `Used`,
  `Must keep`, `Needs review`).

## Tes penjaga

- `tests\test_english_only.py`: tidak ada `locales.js`, `data-i18n`, `t()`/`tr()`,
  atau preferensi `ui/language`; status verdict berbahasa Inggris.
- `tests\test_architecture.py`: helper inti satu deklarasi, `app.js` memuat
  `api.js`, tidak ada framework/CDN/build step di `web\`, dan aturan
  arsitektur lain.
- `tests\test_web_smoke.py`: server nyata + Chromium; menangkap error boot
  module, aset 404, dan overflow.
- `tests\test_server_*.py`: endpoint/presenter, bukan detail DOM.

## Aturan penting

- `web\` tetap aset statis: tanpa bundler, tanpa npm, tanpa framework.
- Logika bisnis tetap di `core\`/`server\`; JS hanya mengirim payload dan
  merender state.
- Jangan menambah dependensi CDN; seluruh aplikasi harus jalan offline.
- Jembatan `app_api.js` sudah dihapus; view mengimpor helper core langsung.
  Saat helper dipindah ke `core\`,
  ganti pemanggilan `app.*` di modul view dengan impor langsung.
