param([string]$WorkDir = (Get-Location).Path, [string[]]$Files = @('baseline.xlsm', 'rc1.xlsm'), [string[]]$Scenarios = @('A_concentrated', 'B_none', 'C_random', 'D_errors', 'E_err_noinst', 'F_oddperiods', 'G_decimals', 'H_err_category'), [string]$OutDir = 'dumps', [int]$N = 300)
$ErrorActionPreference = 'Stop'
$Files = @($Files | ForEach-Object { $_ -split ',' }); $Scenarios = @($Scenarios | ForEach-Object { $_ -split ',' })
$dir = $WorkDir
$od = Join-Path $dir $OutDir; New-Item -ItemType Directory -Force $od | Out-Null
Remove-Item (Join-Path $od '*.txt') -ErrorAction SilentlyContinue   # never compare against dumps of an earlier run
$log = Join-Path $od '_log.txt'; Set-Content $log '# verify (see docs/LEDGER.md)' -Encoding UTF8
$before = @((Get-Process excel -ErrorAction SilentlyContinue).Id)
$xl = New-Object -ComObject Excel.Application
Start-Sleep 2
$mine = @((Get-Process excel -ErrorAction SilentlyContinue).Id | Where-Object { $before -notcontains $_ })
foreach ($p in $mine) { (Get-Process -Id $p).PriorityClass = 'BelowNormal' }
$xl.Visible = $false; $xl.DisplayAlerts = $false; $xl.AutomationSecurity = 1

function Dump($wb, $sb, $tag) {
  foreach ($s in $wb.Worksheets) {
    $name = $s.Name
    if ($name -eq 'MonthlyReport') { $r = $s.Range('A1:BT50') } else { $r = $s.UsedRange }
    $v = $r.Value2
    if ($v -isnot [object[,]]) { [void]$sb.AppendLine("$tag|$name|single|$v"); continue }
    $r0 = $r.Row; $c0 = $r.Column
    for ($i = 1; $i -le $v.GetLength(0); $i++) { for ($j = 1; $j -le $v.GetLength(1); $j++) {
      $x = $v[$i, $j]; if ($null -eq $x) { continue }
      if ($x -is [double]) { $x = 'd' + [BitConverter]::DoubleToInt64Bits($x).ToString('x') } elseif ($x -is [int]) { $x = 'e' + $x } else { $x = 's' + $x }
      [void]$sb.AppendLine("$tag|$name|$($r0 + $i - 1),$($c0 + $j - 1)|$x") } }
  }
}

function Fill($wb, $scn) {
  foreach ($sheetName in 'Spend1', 'Spend2', 'Incomes', 'Bank', 'Credits', 'MonthlyReport', 'YearReport', 'Parameter', 'Options', 'List', 'Calendar') { try { $wb.Sheets($sheetName).Unprotect() } catch { Add-Content $log ("unprotect $sheetName failed: " + $_.Exception.Message) } }
  $lst = $wb.Sheets('List'); $s1 = $wb.Sheets('Spend1')
  if ($scn -eq 'F_oddperiods') {
    $special = @('a*b', 'x?y', '~t', '=eq', '007', 'Case', ' sp ')
    for ($k = 0; $k -lt 7; $k++) { $lst.Cells(12 + $k, 3).NumberFormat = '@'; $lst.Cells(12 + $k, 3).Value2 = $special[$k] }
  }
  $cats = @(11..35 | ForEach-Object { [string]$lst.Cells($_, 3).Value2 })
  $rng = New-Object System.Random 7
  $methods = @('現金', '信用卡1', '信用卡2', '銀行1')
  $baseDate = ([datetime]'2025-06-01').ToOADate()
  $a = New-Object 'object[,]' $N, 6
  $instCats = switch -Wildcard ($scn) { 'A_*' { @(0) } 'E_*' { @(0) } 'B_*' { @() } default { 0..4 } }
  $periods = @(1.5, 0.5, 0, -2, '3', $true, '', 40000, 12, 3, 6, 2)
  for ($i = 0; $i -lt $N; $i++) {
    $ci = $rng.Next(0, 8); $cat = $cats[$ci]
    $d = $baseDate + $rng.Next(0, 560) + $(if ($scn -eq 'F_oddperiods' -and $i % 7 -eq 0) { 0.375 } else { 0 })
    $inst = 1
    if ($instCats -contains $ci -and $rng.Next(0, 3) -eq 0) { $inst = @(3, 6, 12)[$rng.Next(0, 3)] }
    if ($scn -eq 'F_oddperiods' -and $i % 3 -eq 0) { $inst = $periods[$rng.Next(0, $periods.Count)] }
    $amt = if ($scn -eq 'G_decimals') { [math]::Round(10 + $rng.NextDouble() * 900, 2) } else { [double]$rng.Next(50, 5000) }
    $a[$i, 0] = $d; $a[$i, 1] = $cat; $a[$i, 2] = "t$i"; $a[$i, 3] = $methods[$rng.Next(0, 4)]; $a[$i, 4] = $inst; $a[$i, 5] = $amt
  }
  if ($scn -eq 'F_oddperiods') {   # month-end / leap / year-end starts for installments
    $ds = @('2025-01-29', '2025-01-30', '2025-01-31', '2024-02-29', '2025-12-31', '2026-01-31', '2025-08-31')
    for ($k = 0; $k -lt $ds.Count; $k++) { $a[$k, 0] = ([datetime]$ds[$k]).ToOADate(); $a[$k, 4] = 6; $a[$k, 1] = $cats[($k % 7) + 1] }
  }
  $s1.Range($s1.Cells(3, 1), $s1.Cells(2 + $N, 6)).Value2 = $a
  if ($scn -eq 'D_errors' -or $scn -eq 'E_err_noinst') {   # errors that make the original formula fail in every category
    $s1.Cells(7, 6).Formula = '=1/0'           # amount error
    $s1.Cells(9, 1).Value2 = 'abc'             # text date
    $s1.Cells(11, 1).Value2 = -5               # negative date number
    $s1.Cells(13, 1).Value2 = 3000000          # out-of-range date number
    if ($scn -eq 'D_errors') { $s1.Cells(15, 5).Formula = '=NA()'; $s1.Cells(17, 4).Formula = '=NA()' }   # period / payment-method errors
    $s1.Cells(20, 1).ClearContents() | Out-Null  # blank row in the middle
  }
  if ($scn -eq 'H_err_category') { $s1.Cells(5, 2).Formula = '=NA()' }   # only a category error, nothing else
  # the other tables: small and identical across files
  $s2 = $wb.Sheets('Spend2'); $b = New-Object 'object[,]' 30, 6
  for ($i = 0; $i -lt 30; $i++) { $b[$i, 0] = $baseDate + $rng.Next(0, 560); $b[$i, 1] = $cats[$rng.Next(0, 8)]; $b[$i, 2] = "f$i"; $b[$i, 3] = $methods[$rng.Next(0, 4)]; $b[$i, 4] = @(1, 1, 6, 12)[$rng.Next(0, 4)]; $b[$i, 5] = [double]$rng.Next(100, 9000) }
  $s2.Range($s2.Cells(3, 1), $s2.Cells(32, 6)).Value2 = $b
  $wb.Sheets('Incomes').Range('A3:E17').Value2 = $(
    $c = New-Object 'object[,]' 15, 5; for ($i = 0; $i -lt 15; $i++) { $c[$i, 0] = $baseDate + $rng.Next(0, 560); $c[$i, 1] = '獎金'; $c[$i, 2] = "i$i"; $c[$i, 3] = '銀行1'; $c[$i, 4] = [double]$rng.Next(1000, 90000) }; , $c)
  $bk = New-Object 'object[,]' 15, 7
  for ($i = 0; $i -lt 15; $i++) { $bk[$i, 0] = '銀行1'; $bk[$i, 1] = $baseDate + $rng.Next(0, 560); $bk[$i, 2] = "b$i"; $bk[$i, 3] = @('存款', '提款', '轉帳')[$rng.Next(0, 3)]; $bk[$i, 4] = '銀行2'; $bk[$i, 5] = [double]$rng.Next(100, 50000); $bk[$i, 6] = 0 }
  $wb.Sheets('Bank').Range('A10:G24').Value2 = $bk
  $cr = New-Object 'object[,]' 6, 5
  for ($i = 0; $i -lt 6; $i++) { $cr[$i, 0] = '信用卡1'; $cr[$i, 1] = $baseDate + $rng.Next(0, 560); $cr[$i, 2] = "c$i"; $cr[$i, 3] = $null; $cr[$i, 4] = [double]$rng.Next(100, 30000) }
  $wb.Sheets('Credits').Range('A15:E20').Value2 = $cr
}

try {
  $dummy = $xl.Workbooks.Add(); $xl.EnableEvents = $false; $xl.Calculation = -4135
  foreach ($f in $Files) {
    foreach ($scn in $Scenarios) {
      $copy = Join-Path $dir ("v_" + $f); Copy-Item (Join-Path $dir $f) $copy -Force
      $wb = $xl.Workbooks.Open($copy)
      $sb = New-Object System.Text.StringBuilder
      try {
        Fill $wb $scn
        $wb.Sheets('Parameter').Range('R6').Value2 = [double]([datetime]'2026-06-15').ToOADate()
        $mr = $wb.Sheets('MonthlyReport'); $mr.Range('G3').Value2 = 2026; $mr.Range('G4').Value2 = 6
        $sw = [Diagnostics.Stopwatch]::StartNew(); $xl.CalculateFull(); $t = $sw.Elapsed.TotalSeconds
        Dump $wb $sb 'full'
        foreach ($m in 1..12) { $mr.Range('G4').Value2 = $m; $xl.Calculate(); Dump $wb $sb "m$m" }
        $mr.Range('G3').Value2 = 2025; $mr.Range('G4').Value2 = 9; $xl.Calculate(); Dump $wb $sb 'y2025m9'
        foreach ($r6 in '2026-01-31', '2026-02-28', '2026-12-31', '2027-01-01') { $wb.Sheets('Parameter').Range('R6').Value2 = [double]([datetime]$r6).ToOADate(); $xl.Calculate(); Dump $wb $sb "r6_$r6" }
        $wb.Sheets('Spend1').Cells(3, 6).Value2 = 12345; $xl.Calculate(); Dump $wb $sb 'edit1'
        $r7 = $wb.Sheets('Parameter').Range('R7').Value2
        [IO.File]::WriteAllText((Join-Path $od ("{0}__{1}.txt" -f [IO.Path]::GetFileNameWithoutExtension($f), $scn)), $sb.ToString(), [Text.UTF8Encoding]::new($false))
        Add-Content $log ("{0} {1} R7={2} full_s={3:N2} chars={4}" -f $f, $scn, $r7, $t, ($sb.Length))
      } catch { Add-Content $log ("{0} {1} ERROR {2} line={3}" -f $f, $scn, $_.Exception.Message, $_.InvocationInfo.ScriptLineNumber) }
      $wb.Close($false)
    }
  }
  $dummy.Close($false); Add-Content $log 'done'
} catch { Add-Content $log ('ERROR: ' + $_.Exception.Message) }
finally { try { $xl.Quit() } catch {}; [void][Runtime.InteropServices.Marshal]::ReleaseComObject($xl); Start-Sleep 2; foreach ($p in $mine) { Stop-Process -Id $p -ErrorAction SilentlyContinue } }
