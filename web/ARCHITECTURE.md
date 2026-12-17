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
| `web\js\views\analysis.js` | Pintu masuk halaman Analisa + controller (`analysisLoad`, `analysisRun`/`Stop`, `analysisRunMenuAction`, `analysisSet*`); me-re-export ekspor modul `analysis-*`. |
| `web\js\views\analysis-shared.js` | Konstanta, label, dan helper bersama halaman Analisa (ikon, tab, status, payload, preferensi, sort). Tanpa impor ke modul analisa lain. |
| `web\js\views\analysis-rows.js` | Pembangun baris/grup tabel semua tab Analisa (All results, Tables, Report results, Relationships, DAX, M, Unloaded, Health, Best practice, Roles). Tanpa merender DOM. |
| `web\js\views\analysis-menu.js` | Menu konteks tabel Analisa: daftar item, submenu bertingkat, posisi popup, buka/tutup. Tanpa menjalankan aksi. |
| `web\js\views\analysis-graph.js` | Kanvas Relationships: layout pohon per kolom, lane routing, kartu tabel, zoom, drag kartu/kanvas. |
| `web\js\views\analysis-table.js` | Tabel hasil Analisa: ringkasan, header, render baris semua tab, kartu statistik, sinkronisasi tab/sort, detail report lazy. |
| `web\js\views\table-sources.js` | Halaman Table sources: picker workspace/dataset multi-select, mode semua dataset, job pemetaan tabel -> sumber M, tabel sortable dengan pencarian/legenda connector, ekspor. |
| `web\js\views\analysis-lineage-dialog.js` | Dialog lineage: muat graph, render artifact/grup/kartu/edge, outline, zoom/pan/drag, sorot, re-root, ekspor SVG/PNG. |
| `web\js\views\analysis-details.js` | Dialog detail item/tabel/relationship/report/visual/bookmark, raw metadata, preview nilai, TMSL model. |
| `web\js\views\analysis-export.js` | Ekspor halaman Analisa: lineage, dependensi, objek JSON/XLSX, uses, seluruh tab, Mermaid. |
| `web\js\views\compare.js` | Halaman Compare model: picker sumber/target, job compare read-only, tree hasil, detail TMDL/TMSL persis, options dialog, validate/export/script. |
| `web\js\views\metadata-tsd.js` | Generate TSD: source, auto scope, instance/workspace, picker, workbooks-only/batch, payload, render TSD, capture/cache, sidecar, preview. |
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
  `applyWorkflowPhases()`, lalu memuat state lineage/partisi/compare/backup/table-sources bila perlu. Halaman `table-sources` diinisialisasi lazy lewat hook `nav.js` (`tableSourcesInit`).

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
`choosePicked`, `showFileDialog`, `openFolderPicker`, `openFilePicker`.

Catatan: `finishJob` memanggil `inspectTsd`, `loadCatalogStatus`, dan
`loadSettings`; helper lintas modul diimpor langsung dari `js/core/api.js`,
`ui.js`, `jobs.js`, `nav.js`, dan `files.js`.

## Peta `js\views\metadata-tsd.js`

Ekstraksi: `loadInstances`, `renderModelAvailability`, `loadWorkspaces`,
`loadModelContents`, `loadReportContents`, `applyReportDefaults`,
`autoSelectCatalog`, `refreshPbix`, `batchReports`, `batchSelectedIds`,
`batchDatasetIds`, `renderBatchHint`, `renderBatchReports`, `setBatchMode`,
`buildMetadataPayload`, `renderExtractResult`, `startExtractProgress`,
`runExtraction`, `runAll`, `renderPipelineResult`, `screenshotTarget`,
`renderScreenshotTarget`, `canRunAll`, `canExtract`, `hasReportWorkbook`,
`renderRunAction`, `isWorkbooksOnly`, `effectiveScope`, `syncDocumentPanels`,
`autoFillReportName`.

TSD: `tsdPayload`, `markChecklist`, `renderTsdState`, `loadTsdState`,
`inspectTsd`, `scheduleTsdInspect`, `startTsdProgress`, `renderTsdResult`,
`runTsd`, `captureTsdScreenshots`, `clearTsdCache`, `openTsdDocument`,
`openTsdFolder`, `loadTsdManual`, `saveTsdManualFile`, `tsdManualPath`,
`openJsonDialog`, `saveJsonDialog`.

`runAll()` menjalankan `POST /api/tsd/run-all` (report + model + TSD +
screenshot) untuk satu report; `isWorkbooksOnly()`/batch atau sumber yang
belum siap jatuh ke `runExtraction()` (workbook saja). `effectiveScope()`
mengisi `#scope` tersembunyi: Service `both`, Desktop model lokal `both`,
Desktop live `report`; nilai `#scope` hanya dipakai mode Workbooks only.
`#shotEnabled` berada di samping tombol dan default aktif untuk Service satu
report. `#runTsd` adalah **Rebuild document**. Panel Document/Screenshot ada
di `<details id="advancedOptions">`; batch dan scope ada di
`<details id="advancedWorkbooks">`. Screenshot tidak punya picker sendiri:
`tsdPayload()` menurunkan `workspace_id`/`report_id` dari combo
`reportWorkspace`/`serviceReport` lewat `screenshotTarget()`.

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
- Tombol **Reload** per sisi di baris Workspace dan Power BI Desktop instance (`cmpSourceWorkspaceReload`, `cmpSourceDesktopReload`, `cmpTargetWorkspaceReload`, `cmpTargetDesktopReload`) memanggil `refreshCompareState()`: `GET /api/compare/state?t=…`, mengisi ulang ketiga combo sambil mempertahankan workspace/port/model yang masih ada, lalu menampilkan toast (hint instance kosong atau "Lists reloaded"). Tanpa reload halaman; tidak memakai job karena handler sinkron berjalan di threadpool.
- Baris **Semantic model** punya tombol `cmpSourceModelReload`/`cmpTargetModelReload` (`refreshCompareModels`): hanya memanggil `/api/analysis/workspaces/{id}/datasets`, mempertahankan model terpilih bila masih ada, dan nonaktif selama workspace kosong atau saat reload berjalan (`dataset.busy`).
- Definisi yang ditampilkan adalah output TOM/TMDL atau TMSL persis; JS tidak menyusun/menebak definisi.
- Diff pane memakai `.diff-code` tinggi `clamp(320px,45vh,620px)` dan highlight per baris (TMDL atau JSON/TMSL). Baris sejajar: `is-source` hijau, `is-target` merah, `is-spacer` hatch selebar panel dengan border blok (`is-block-start`/`is-block-end`), `diff-token` untuk perubahan intra-baris; semua baris memakai tinggi `1.65em` agar tidak bergeser, dan scroll kedua pane disinkronkan.

## Peta `js\views\analysis*.js`

Halaman Analisa dipecah menjadi sembilan modul dengan arah impor satu arah
(P3.2). `analysis.js` tetap pintu masuk dan me-re-export ekspor modul anak
sehingga `app.js` stabil, tetapi **jangan membacanya penuh**: cari nama fungsi
dengan `grep`, lalu baca jendela kecil di modul yang tepat.

```
analysis-shared -> analysis-rows -> analysis-menu -> analysis-graph -> analysis-table
                                                      \-> analysis-details
                                                      \-> analysis-export
analysis-lineage-dialog  (mandiri, hanya impor shared)
```

| Modul | Isi utama | Batas impor |
|---|---|---|
| `analysis.js` (~750) | Controller: `analysisLoad`, `analysisLoadDatasets`, `analysisRun`, `analysisStop`, `analysisRunMenuAction` (dispatch aksi menu), `analysisSetSubtree`/`analysisSetTableSubtree`/`analysisSetReportRowOpen` | semua modul analisa |
| `analysis-shared.js` (~900) | Konstanta (`ANALYSIS_TABS`, `ANALYSIS_ICONS`, `MENU_ICONS`, `HEALTH_RULES`, `HEALTH_RULE_HELP`, `LINEAGE_*`, `REL_*`, `DETAIL_GROUPS`); `analysisPayload`, `analysisApplyPrefs`, `analysisSavePrefs`, `analysisNote`, `tStatus`, `analysisStatusChip`/`Cell`, `analysisNameCell`, `analysisFindItem`/`FindReport`, `analysisIsOpen`, `analysisSortItems`, `analysisFmtBytes`, `analysisExportState`, `analysisApplyTabTools` | hanya `js\core\*` |
| `analysis-rows.js` (~1.480) | `analysisFlatRows`, `analysisTreeGroups`/`TreeView`/`ChildGroups`, `analysisTableSummary`, `analysisTableInfo`, baris per tab: `analysisRelationshipRows`, `analysisDaxRows`, `analysisMRows`, `analysisUnloadedRows`, `analysisHealthRows`, `analysisBestPracticeRows`, `analysisRoleRows`, `analysisReportPageRows`/`VisualRows`/`FilterRows` | `js\core\*`, shared |
| `analysis-menu.js` (~720) | `analysisMenuEntries`, `analysisSubmenuEntries`, `analysisMenuMarkup`, `analysisOpenMenu`/`CloseMenu`, `analysisOpenSubmenu`/`OpenSubmenu2`, `copyTextValue` | `js\core\*`, shared, rows |
| `analysis-graph.js` (~410) | `analysisRenderGraph`, `analysisRelTreeLayout`, `analysisRelRoutePath`, `analysisLane*`, `analysisPairCard`, `analysisGraphSide`, `applyAnalysisZoom`, drag kartu (`analysisBeginRelNodeDrag`/`MoveRelNode`/`EndRelNodeDrag`) | `js\core\*`, shared, rows |
| `analysis-table.js` (~570) | `analysisHead`/`Body`/`Render`, `analysisApply`, `analysisSetTab`, `analysisSetSort`, `applyAnalysisCellTitles`, `analysisReportRows` + `analysisLoadReportDetail` | `js\core\*`, shared, rows, menu, graph |
| `table-sources.js` (~700) | `tableSourcesInit`, `tableSourcesRender`, panel `#srcPanel`, dialog `#srcPickerDialog`, picker workspace/model (`#srcWsList`/`#srcModelList`/`#srcAllModels`), tabel sortable `#srcTableBody`, pencarian `#srcSearch`, ekspor `#srcExportBtn` | `js\core\*` |
| `analysis-lineage-dialog.js` (~1.430) | Seluruh `analysisLineage*` (`analysisLineageOpen`, `analysisLineageRender`, `analysisLineageApplyView`, `analysisLineageReroot`, `analysisLineageDrag*`, `analysisLineageSvgDocument`/`PngData`), `analysisLoadLineage`, `analysisExportLineageImage` | `js\core\*`, shared |
| `analysis-details.js` (~1.270) | `analysisOpenItemDetails`/`analysisItemTabs`/`analysisRenderItemDetails`, markup `analysisItem*`, `analysisOpenDetails`, `analysisOpenRawMetadata`/`Reload`/`Reset`, `analysisOpenPreview`/`RunPreview`/`ResetPreview`, `analysisOpenReportInfo`/`VisualDetails`/`BookmarkDetails`/`RelationshipDetails`, `analysisOpenModelTmsl`, `analysisHealthOpen` | `js\core\*`, shared, rows, menu, table, lineage-dialog |
| `analysis-export.js` (~100) | `analysisExport`, `analysisExportLineage`, `analysisExportDependencies`, `analysisExportObject`, `analysisExportUses`, `analysisCopyMermaid` | `js\core\*`, shared, menu, lineage-dialog |

`tests\test_architecture.py` menjaga batas tiap modul: modul anak tidak boleh
mengimpor `analysis.js`, dan modul bawah tidak boleh mengimpor modul atas.

### Catatan perilaku per tab

- `analysisFlatRows` menyertakan `state.analysis.functions` (user-defined
  function) dengan Type `User-defined function` beserta menu konteks; pemanggil
  ditampilkan sebagai grup `Used in artifacts`. `state.analysis.report_measures`
  (measure level report dari PBIR `reportExtensions.json`) ditambahkan sebagai
  baris Type `Measure` dengan Table `Report level measures`, Source nama report,
  `Has error` `—`, dan menu konteks berisi Copy text, View DAX expression,
  Report measure details, serta View lineage/View lineage graph (membawa
  `report_id` karena nama report measure tidak unik antar report); baris tetap
  bisa di-expand ke grup pemakaian visual/filter. `analysisDaxObjects` juga
  menyertakan report measures (Table `Report level measures`, Source type
  `Report`) sehingga tab DAX expressions memuat ekspresinya.
- Tab `Tables` memakai 11 kolom (`Name | Type | Table | Source | Data type |
  Size | Status | # used | Has error | Mode | Partitions`) dan mengurutkan tabel
  ukuran terbesar. Baris anak berasal dari payload `tables[].children`
  (`build_table_groups`): 8 grup reference export template. `analysisChildGroups`
  dipanggil dengan `{statusChip, menus}` untuk tab ini, sedangkan All results
  memakai perilaku lama (tanpa chip/menu anak).
- Tab `Report results` memakai 9 kolom (`Name | Type | Source | Visuals |
  Broken visuals | Views | Pages | Theme | Practice score`) dan pohon report →
  `Report level measures`/`Custom visuals`/page/report filter →
  visual/page filter → nested visual/visual filter → field.
  `analysisReportPageRows`/`analysisReportVisualRows`/
  `analysisReportFilterRows` merender payload `reportDetail.pages[].visuals`
  (flat dengan `parent_id`) + `report_filters`; `analysisReportMeasureRows`
  merender `reportDetail.report_measures` (item `report-measure`, menu
  details/lineage) dan `analysisReportCustomVisualRows` merender
  `reportDetail.custom_visuals` (Type AppSource/Organizational/Private,
  Source publisher). Tidak ada label grup `Pages`/`Visuals`. Semua grup
  collapsed secara default; search aktif membuka grup/report/page yang cocok,
  dan `Expand all`/`Collapse all` tetap override. `Visuals`
  report/page memakai `container_count`, dan `Practice score` memakai skor PBI
  Inspector dari payload report.
- Tab `Relationships` (table view) memakai 10 kolom `Name | ID | Is active |
  Cross filter | Cardinality | Status | Auto created | DAX uses | From column |
  To column`, urut Name secara default. Nilainya berasal dari
  `core\relationship_export.relationship_row` (`label` ASCII, `relationship_id`
  GUID, `cardinality`, `auto`, `used`).
- Ekspor: `analysisExportState`/`analysisExport` mengizinkan tab `all`,
  `tables`, `report`, `relationships`, `dax`, `m`, `unloaded`, `health`,
  `bestpractice`, dan `roles`. Label tombol mengikuti tab (**Export tables**,
  **Export reports**, **Export health**, …) dan memanggil
  `POST /api/analysis/export` dengan tab masing-masing.
- Menu function/hierarchy memakai submenu bertingkat (`#analysisSubmenu`,
  `#analysisSubmenu2`); `Model details` memanggil job TMSL dari Fabric API,
  bukan TOM. Rantai menu tabel: `Table options` → `isAvailableInMdx options` /
  `Model options` / `Exports` (tingkat ketiga di `#analysisSubmenu2`).
- Dialog lineage memakai id `#analysisLineage*`; tata letak, edge, dan outline
  datang dari server. Kartu/grup/artifact tidak bisa digeser (posisi selalu dari
  server); kanvas hanya pan dari area kosong, zoom, klik untuk sorot, dan
  double-click untuk re-root. Tombol `#expandLineageGraph` men-toggle
  `#analysisLineageDialog.is-max` (Maximize/Restore).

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
  `#runExtractLabel`, `#shotTarget`, `#shotEnabled` (header),
  `#extractionOnly`/`#scopeRow` (Workbooks only), `#advancedOptions`,
  `#advancedWorkbooks`. Tidak ada `#view-tsd`, `#goTsd`, `#doneToTsd`,
  atau `#backToExtract`.
- Combo: `<select>` asli disembunyikan (`.combo-native`), tombol
  `.combo-button`, popup bersama `#comboPopup` + `#comboSearch` + `#comboList`.
- Analisa: tabel `#analyzeTable`, tab `data-tab`, baris membawa
  `data-item-kind`/`data-item-table`/`data-item-name`; menu `#analysisMenu`.
- Lineage dialog: semua id berawalan `analysisLineage*` (mis.
  `#analysisLineageDialog`, `#analysisLineageCanvasWrap`,
  `#expandLineageGraph`) agar tidak bentrok dengan halaman Lineage.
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
