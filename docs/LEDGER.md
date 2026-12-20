# 記帳本（SavingBook xlsm）

本程式輸出的「固定／浮動／收入／轉帳」要貼進的 Excel 活頁簿：`2026 SavingBook v3.5a 優化版空白 v8.xlsm`（空白範本，放在 `web/test/fixtures/`，不進版控）。這份文件記錄它的結構、效能量測、rc1 的改動與重現方法。網頁複製欄位與帳本表頭的對照由 `export.test.cjs` 檢查（見 [TESTING.md](TESTING.md)）。

## 結構

| 工作表 | 用途 | 貼上欄位 |
| --- | --- | --- |
| `Spend1`、`Spend2` | 浮動、固定支出（第 3 列起；第 2 列是表頭） | 日期、消費類型、摘要、消費方式、分期數、金額 |
| `Incomes` | 收入 | 日期、收入類型、摘要、收入形式、金額 |
| `Bank` | 帳戶餘額（第 2–6 列）與轉帳明細（第 10 列起） | 帳戶名稱、日期、摘要、存/提/轉、轉入銀行、金額、手續費 |
| `Credits` | 信用卡繳費紀錄（第 15 列起） | 信用卡名稱、日期、摘要、繳款方式、還款金額 |
| `MonthlyReport`、`YearReport` | 月報、年報（全是公式） | 無；`MonthlyReport!G3、G4` 是年月輸入，`YearReport!Q2` 引用 `G3` |
| `Parameter`、`Options`、`List`、`Lang`、`Calendar` | 參數、設定、下拉清單、語系、行事曆 | 無 |

- 資料表的範圍用定義名稱動態界定：`spd1A`、`incomeE`、`bankB`、`cardE` 等是 `INDEX(欄,首列):INDEX(欄,Parameter!R1…R5)`，`R1…R5` 用 `MATCH(9.99E+307, 欄)` 找最後一列，所以公式只掃實際有資料的列，不是固定 65,500 列。
- 兩張報表彼此不依賴對方的公式格，只依賴資料表、`Parameter`、`Options`、`List`。
- 報表的支出類別格（`MonthlyReport!J8:BR32`，25 個類別 × 31 天）分兩段：`SUMIFS` 取當日消費，加上一段 `SUMPRODUCT` 展開分期；後者由 `Parameter!R7`（`COUNTIF(spd1E,">1")`，有分期才大於 0）守門。
- 計算流程（VBA）：開檔時 `Workbook_Open` 切手動、跳到本月、重算報表、顯示提醒，再切回自動；進入報表時切自動、離開時切手動；資料表沒有事件，編輯只累積待算；存檔前 `CalculateBeforeSave` 為真。

## 效能量測

環境：Excel 2013 32 位元、4 執行緒、巨集啟用但關閉事件（不執行 `Workbook_Open`）。假資料：`Spend1`＝N 筆、`Spend2`＝N/10、`Incomes` 與 `Bank`＝N/20、`Credits`＝N/50；分期有兩種配置：隨機（10% 的 `Spend1` 分散在 5 個類別）與集中（只有「外食」一個類別有分期，約 2%）。單次量測在同一台機器上的波動可到三成，下表的差距小於這個幅度時不算改善。

| 資料量 | 整本全算 | MonthlyReport | YearReport | 改一筆資料後再算 |
| --- | --- | --- | --- | --- |
| 空白 | 0.2 秒 | 0.1 秒 | 0.03 秒 | — |
| 1,000 筆 | 4.4 秒 | 3.2 秒 | 0.8 秒 | 4.0 秒 |
| 10,000 筆 | 33.9 秒 | 26.1 秒 | 7.5 秒 | 36.9 秒 |
| 60,000 筆 | 219 秒 | 192 秒 | 48 秒 | — |

結論：
- 成本與資料筆數近似成正比，來源是兩張報表的陣列公式（`MonthlyReport` 約 2,400 個 `SUMIFS`／`SUMPRODUCT`，`YearReport` 約 1,350 個 `SUMPRODUCT`）；定義名稱每被引用一次就重建一次。
- 改一筆資料後進報表，幾乎等於整本重算。
- 不是瓶頸：`Calendar` 的自訂函式（0.03 秒）、開檔（原檔 1.8 秒；第一次啟動 Excel 的 9–13 秒是程序冷啟動）、用 Excel 重存檔補快取值（開檔時間沒有差別）、`Protect`／`Unprotect`、`OFFSET` 名稱（只用在資料驗證）。
- 停用巨集時自訂函式變 `#NAME?`，每次重算都還是待算，量到的「全算後再算一次還要 4 秒」是假象。量測一律用巨集啟用、關閉事件。

## rc1

只改 `MonthlyReport` 的 775 個類別格（`J8:BR32` 中走 `Parameter!R7` 守門的那段），其餘公式與 VBA 一字不動：

```
…+IF(Parameter!$R$7=0,0,SUMPRODUCT(…原式…))
…+IF(Parameter!$R$7=0,0,IF($BU8=0,0,SUMPRODUCT(…原式…)))
```

`BU8:BU32` 是隱藏輔助格（第 73 欄起本來就是隱藏欄），一個類別一格，值為 0 表示「這個類別沒有任何分期期數大於 1 的列，且該類別的資料沒有會讓原式出錯的內容」：

```
SUMPRODUCT(IF(ISNUMBER(spd1A),IFERROR((spd1B=List!$C11)*(IF(ISNUMBER(spd1E),IF(spd1E>=1,spd1E,1),1)>1)*(YEAR(spd1A)>0),1),0))
```

為何結果不變：
- 輔助格為 0 時，原式每一列的條件都是 0（類別不符為 0；期數 ≤ 1 時「月差 ≥ 1 且 < 期數」不可能成立），所以總和恰為 0。
- 類別或日期出錯（含負數、大於 2958465 的日期）時，原式在每個類別都會出錯，輔助格也取 1，走原式，錯誤照原樣傳出，不會把錯誤變成 0。期數是錯誤、文字、布林時，原式本來就當作 1 期、不會出錯，輔助格不受影響。
- 外層的 `R7` 守門保留，所以 `R7=0` 時的行為與原版相同。
- 不用 `COUNTIFS`：類別名稱含 `~`、以 `=`、`<`、`>` 開頭、像數字或日期時，`COUNTIFS` 的比對不等於 `=`，可能誤判為 0。

效益：沒有分期的類別（25 個類別通常只有少數有分期）不再每格掃整個資料表。實際數字見下表，取決於分期集中在幾個類別。

1 萬筆、分期集中在一個類別，機器上沒有其他負載，基準版與 rc1 交替各量兩次（秒，兩次之間差不到 10%）：

| 動作 | 基準版 | rc1 | 變化 |
| --- | --- | --- | --- |
| 整本全算 | 39.0／39.2 | 28.1／27.0 | 約 −29% |
| 改一筆資料後再算（等於進報表要等的時間） | 38.5／34.8 | 25.6／22.1 | 約 −35% |
| 換月（改 `G4`）後再算 | 25.4／27.0 | 17.1／13.4 | 約 −42% |
| 改 `R6` 後再算 | 15.1／14.8 | 17.5／14.4 | 沒有差別（`YearReport` 為主，沒動） |

- 省下的是「沒有分期的類別」不再掃整個資料表；`YearReport` 沒改，所以只要換月以外的動作仍以它為底。
- 分期隨機分散在 5 個類別時（較差的情況），單次、非安靜條件下的整本全算約 33.9 秒降到 28.0 秒，改善較小。分期越集中，節省越多。
- 資料量小時絕對差距不大：1,000 筆時整本全算約 4～6 秒降到 3.4～4.5 秒。

驗證（`tools/ledger/`）：
- 同一份假資料、同一套操作，基準版與 rc1 各傾印所有工作表，逐格比對（數值以 IEEE 位元比，錯誤值比種類）。
- 情境（`verify.ps1`）：`A_concentrated` 分期集中在一個類別；`B_none` 完全沒有分期；`C_random` 分期隨機；`D_errors` 日期錯誤（文字、負數、超出範圍）、金額 `1/0`、期數與付款方式 `#N/A`；`E_err_noinst` 分期集中加上日期與金額錯誤；`F_oddperiods` 非整數／文字／布林／負數／超大期數、含 `* ? ~ =` 與空白的類別名稱、月底與閏年與跨年起算、帶時間小數的日期；`G_decimals` 含小數金額；`H_err_category` 只有一個類別儲存格是 `#N/A`。類別錯誤獨立成一個情境，因為它會讓所有類別的原式都出錯，蓋掉日期與金額錯誤各自的檢查。
- 操作：全算、逐月切換 `G4`、切年、改 `R6`（月初、月底、跨年）、改一筆資料。
- 結果：8 個情境、每個約 10.9 萬格，rc1 與基準版全部相同。三個對照版用來證明測試抓得到問題：輔助格強制為 0 的版本，除了沒有分期的 `B_none` 之外 7 個情境都不同；少了 `YEAR(spd1A)>0` 的版本，只有日期錯誤的 `D_errors`、`E_err_noinst` 不同（其餘 6 個相同，正是預期）。
- 驗證流程本身的防呆：找不到基準傾印、候選缺檔、傾印為空、情境中途出錯，都會讓比對失敗，不會顯示相同；每次執行前先清掉舊傾印。

## 沒做的改動

| 改動 | 為何不做 |
| --- | --- |
| `SUMPRODUCT` 改 `SUMIFS`、資料表加輔助欄、改寫分期邏輯 | 在髒資料上語意不同（空白、文字數字、錯誤值、萬用字元、浮點加總順序），不能保證結果相同；輔助欄還會動到匯入巨集與排序篩選 |
| 兩張報表分開計算（`EnableCalculation`） | 重新啟用時整張重算；關閉期間存檔會存進舊的快取值 |
| 移除 `fullCalcOnLoad` | 停用巨集時會改變看到的內容；開檔本來就不慢 |
| 第 331 行「自動模式略過 `YearReport.Calculate`」 | 再算一次乾淨的表只要 0.01 秒，沒有收益 |
| 抽出重複的 `DATE` 邊界、改寫 `TRANSPOSE`、合併同表 `SUMPRODUCT` | 純量沒有收益；後兩者會改變浮點加總順序 |

rc2 的候選（暫不做，等 rc1 的實際使用結果）：

rc1 之後，`MonthlyReport` 單格計算時間加總約 52 秒（單執行緒；1 萬筆、分期集中；`measure_scaling.ps1 -RegionsFile` 量），分佈：

| 區塊 | 格數 | 佔比 | 單格平均 |
| --- | --- | --- | --- |
| 類別格 `J8:BR32` | 775 | 43% | 29 毫秒 |
| 信用卡區 `A32:C41` | 20 | 28% | 737 毫秒 |
| 第 37、33、36 列（每日收入、銀行、未分類支出） | 85 | 約 19% | 96～128 毫秒 |
| 其餘約 30 種 | — | 約 10% | — |

- 類別格的 `SUMIFS`：每格都還有一個 `SUMIFS`，而 25 個類別通常大多沒有資料。想法是比照 rc1 加「該類別有沒有任何資料」的輔助格，沒有就整格為 0（`SUMIFS` 在沒有任何列符合時本來就是 0）。必須用同一個比對語意判斷「有沒有資料」，不能用 `COUNTIF`／`COUNTIFS`（萬用字元、運算子、超過 255 字元時與 `SUMIFS` 的行為要逐項驗證）。未驗證。
- 信用卡區：Opus 的設計是每張卡一個命中格加每種公式型態一個錯誤格，兩格都是 0 才跳過，各加項各自守門；輔助格必須和公式在同一張表（VBA 只算單一工作表）；不可把 `*(spd1F)` 從錯誤格拿掉。用 3 張卡時 `spdchk` 的逐列 `SUMIF` 約少 60%（推算）；用滿 10 張卡或資料有一筆會出錯就省不到，還多約 10%。需要驗證負零（−0）與 12 個新情境、4 個對照版。
- `YearReport`（約 9 秒）沒有找到能保證相同的守門。

## 重現

需要 Excel（COM）、PowerShell 7、Python。在放帳本副本的資料夾（不進版控）執行，`baseline.xlsm` 是原檔副本。

```bash
python -I tools/ledger/build_rc1.py baseline.xlsm rc1.xlsm              # 建 rc1（直接改 sheet XML，不經 Excel）
python -I tools/ledger/build_rc1.py baseline.xlsm rc1_zero.xlsm --force-zero   # 對照版：輔助格強制為 0
pwsh -File tools/ledger/verify.ps1 -WorkDir . -Files baseline.xlsm,rc1.xlsm,rc1_zero.xlsm,rc1_noyear.xlsm
python -I tools/ledger/compare_dumps.py dumps baseline rc1               # 必須全部 IDENTICAL
python -I tools/ledger/build_rc1.py baseline.xlsm rc1_noyear.xlsm --no-year   # 對照版：輔助公式少了 YEAR 項
python -I tools/ledger/compare_dumps.py dumps baseline rc1_zero --expect-diff --same=B_none   # 其餘情境必須不同
python -I tools/ledger/compare_dumps.py dumps baseline rc1_noyear --expect-diff --same=A_concentrated,B_none,C_random,F_oddperiods,G_decimals,H_err_category
pwsh -File tools/ledger/measure_scaling.ps1 -WorkDir . -Source rc1.xlsm -Sizes "1000,10000" -Concentrate [-Quick]
```

- 腳本只開副本（`Copy-Item` 後再開），`AutomationSecurity=1` 加 `EnableEvents=$false`，不會執行 `Workbook_Open`；同時只開一個 Excel，結束時只結束自己啟動的那個程序。
- 修改 VBA 才需要 Excel 的「信任存取 VBA 專案物件模型」，用完請取消；rc1 不需要。
- 改公式後務必重跑 `verify.ps1`，而且要含錯誤值與非整數期數的情境；沒有先證明對照版會出現差異的比對，不能算數。
