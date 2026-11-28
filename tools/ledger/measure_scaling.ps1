param([string]$WorkDir = (Get-Location).Path, [string]$Source = 'baseline.xlsm', [string]$Sizes = '1000,10000', [string]$Out = 'results.txt', [switch]$Concentrate, [switch]$Quick, [string]$RegionsFile = '')
$ErrorActionPreference = 'Stop'
# -File passes 1000,10000 as one string (and an int[] cast would read it as 100010000), so split it here
$SizeList = @($Sizes -split ',' | ForEach-Object { [int]$_ })
if (($SizeList | Measure-Object -Maximum).Maximum -gt 100000) { throw 'Sizes above 100000 rows are not supported (memory)' }
$dir = $WorkDir
$work = Join-Path $dir 'work2.xlsm'
$outPath = Join-Path $dir $Out
Copy-Item (Join-Path $dir $Source) $work -Force
Set-Content -Path $outPath -Value "# macros ENABLED, events OFF at open (no Workbook_Open), Bank/Credits filled, R6=2026-12-31 (ends at 12-30 after the scenarios), source=$Source concentrate=$Concentrate" -Encoding UTF8
function Log($s) { Add-Content -Path $outPath -Value $s -Encoding UTF8 }

$before = @((Get-Process excel -ErrorAction SilentlyContinue).Id)
$xl = New-Object -ComObject Excel.Application
Start-Sleep -Seconds 2
$mine = @((Get-Process excel -ErrorAction SilentlyContinue).Id | Where-Object { $before -notcontains $_ })
foreach ($p in $mine) { (Get-Process -Id $p).PriorityClass = 'BelowNormal' }
$xl.Visible = $false; $xl.DisplayAlerts = $false
$xl.AutomationSecurity = 1   # macros allowed (UDFs run); events are switched off below so Workbook_Open does not fire
try {
  $dummy = $xl.Workbooks.Add()
  $xl.Calculation = -4135
  $xl.EnableEvents = $false
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $wb = $xl.Workbooks.Open($work)
  Log ("open_s={0:N1}" -f $sw.Elapsed.TotalSeconds)
  foreach ($n in 'Spend1','Spend2','Incomes','Bank','Credits','MonthlyReport','YearReport','Parameter','Options','Calendar') { try { $wb.Sheets($n).Unprotect() } catch {} }
  $p = $wb.Sheets('Parameter')
  $p.Range('R6').Value2 = [double]([datetime]'2026-12-31').ToOADate()
  $wb.Sheets('MonthlyReport').Range('G3').Value2 = 2026
  $wb.Sheets('MonthlyReport').Range('G4').Value2 = 11
  Log ("Parameter H3:H5=" + ((3..5 | ForEach-Object { $p.Cells($_,8).Text }) -join '|') + "  Credits row14=" + ((1..5 | ForEach-Object { $wb.Sheets('Credits').Cells(14,$_).Text }) -join '|') + "  Bank row9=" + ((1..7 | ForEach-Object { $wb.Sheets('Bank').Cells(9,$_).Text }) -join '|'))

  $rng = New-Object System.Random 42
  $spendTypes = @('外食','食材','水果','點心','電器用品'); $incTypes = @('薪水（夫）','薪水（妻）','獎金')
  $methods = @('現金','信用卡1','信用卡2','信用卡3','銀行1','銀行2'); $start = [datetime]'2026-01-01'
  $bankTypes = @($p.Cells(3,8).Value2, $p.Cells(4,8).Value2, $p.Cells(5,8).Value2)
  function Put($ws, $row, $arr, $rows, $cols) { if ($rows -le 0) { return }; $ws.Range($ws.Cells($row,1), $ws.Cells($row+$rows-1,$cols)).Value2 = $arr }
  $prev = 0
  foreach ($n in $SizeList) {
    $add = $n - $prev; $prev = $n
    if ($add -gt 0) {
      $a = New-Object 'object[,]' $add,6
      for ($i=0;$i -lt $add;$i++){ $a[$i,0]=$start.AddDays($rng.Next(0,331)).ToOADate(); $a[$i,1]=$spendTypes[$rng.Next(0,5)]; $a[$i,2]="item$i"; $a[$i,3]=$methods[$rng.Next(0,6)]; $a[$i,4]=$(if($rng.Next(0,10) -eq 0 -and (-not $Concentrate -or $a[$i,1] -eq $spendTypes[0])){@(3,6,12)[$rng.Next(0,3)]}else{1}); $a[$i,5]=[double]$rng.Next(50,5000) }
      Put $wb.Sheets('Spend1') (3 + $n - $add) $a $add 6
      $m = [int]($n/10); $a2 = New-Object 'object[,]' $m,6
      for ($i=0;$i -lt $m;$i++){ $a2[$i,0]=$start.AddDays($rng.Next(0,331)).ToOADate(); $a2[$i,1]=$spendTypes[$rng.Next(0,5)]; $a2[$i,2]="fix$i"; $a2[$i,3]=$methods[$rng.Next(0,6)]; $a2[$i,4]=$(if($rng.Next(0,5) -eq 0){@(6,12,24)[$rng.Next(0,3)]}else{1}); $a2[$i,5]=[double]$rng.Next(100,9000) }
      Put $wb.Sheets('Spend2') 3 $a2 $m 6
      $k = [int]($n/20); $a3 = New-Object 'object[,]' $k,5
      for ($i=0;$i -lt $k;$i++){ $a3[$i,0]=$start.AddDays($rng.Next(0,331)).ToOADate(); $a3[$i,1]=$incTypes[$rng.Next(0,3)]; $a3[$i,2]="inc$i"; $a3[$i,3]='銀行1'; $a3[$i,4]=[double]$rng.Next(1000,90000) }
      Put $wb.Sheets('Incomes') 3 $a3 $k 5
      $b = [int]($n/20); $a4 = New-Object 'object[,]' $b,7
      for ($i=0;$i -lt $b;$i++){ $a4[$i,0]=@('銀行1','銀行2','銀行3')[$rng.Next(0,3)]; $a4[$i,1]=$start.AddDays($rng.Next(0,331)).ToOADate(); $a4[$i,2]="b$i"; $a4[$i,3]=$bankTypes[$rng.Next(0,3)]; $a4[$i,4]='銀行4'; $a4[$i,5]=[double]$rng.Next(100,50000); $a4[$i,6]=0 }
      Put $wb.Sheets('Bank') 10 $a4 $b 7
      $c = [int]($n/50); $a5 = New-Object 'object[,]' $c,5
      for ($i=0;$i -lt $c;$i++){ $a5[$i,0]=@('信用卡1','信用卡2','信用卡3')[$rng.Next(0,3)]; $a5[$i,1]=$start.AddDays($rng.Next(0,331)).ToOADate(); $a5[$i,2]="c$i"; $a5[$i,3]=$null; $a5[$i,4]=[double]$rng.Next(100,30000) }
      Put $wb.Sheets('Credits') 15 $a5 $c 5
    }
    $sw.Restart(); $xl.CalculateFull(); $full = $sw.Elapsed.TotalSeconds
    $sw.Restart(); $xl.Calculate(); $again = $sw.Elapsed.TotalSeconds
    Log ("N={0} spend1={0} | CalculateFull_s={1:N2} Calculate_again_s={2:N2}  R1..R5={3}" -f $n, $full, $again, ((1..5 | ForEach-Object { $p.Cells($_,18).Value2 }) -join ','))
    if ($RegionsFile) {   # time MonthlyReport formula families (JSON: [{id,count,first,last,sig,cells[]}]): each cell is dirtied and calculated alone, times are summed
      $mr = $wb.Sheets('MonthlyReport'); $tot = 0.0
      foreach ($fam in (Get-Content $RegionsFile -Raw -Encoding UTF8 | ConvertFrom-Json)) {
        $sum = 0.0
        foreach ($addr in $fam.cells) { $cell = $mr.Range($addr); $cell.Dirty(); $sw.Restart(); $cell.Calculate(); $sum += $sw.Elapsed.TotalSeconds }
        $tot += $sum
        Log ("   family {0,3} cells={1,4} {2}..{3} sum_s={4:N2} avg_ms={5:N1}  {6}" -f $fam.id, $fam.count, $fam.first, $fam.last, $sum, (1000 * $sum / $fam.count), $fam.sig)
      }
      Log ("   families total (single-cell sum, not wall time) sum_s={0:N2}" -f $tot)
    }
    if (-not $Quick) {   # -Quick: skip the per-sheet and single-cell probes, keep the full calculation and the editing scenarios
    foreach ($name in 'Parameter','YearReport','MonthlyReport','Credits','Bank','Calendar') {
      $ws = $wb.Sheets($name)
      $sw.Restart(); $ws.Calculate(); $t1 = $sw.Elapsed.TotalSeconds
      $ws.UsedRange.Dirty(); $sw.Restart(); $ws.Calculate(); $t2 = $sw.Elapsed.TotalSeconds
      Log ("   {0,-14} Calculate_after_full_s={1:N2}  dirty+Calculate_s={2:N2}" -f $name, $t1, $t2)
    }
    # single-cell probes (which formula is the expensive one)
    foreach ($probe in @(@('Credits','B2'), @('YearReport','D4'), @('Bank','B2'), @('MonthlyReport','J8'), @('MonthlyReport','C16'), @('MonthlyReport','K8'))) {
      $c = $wb.Sheets($probe[0]).Range($probe[1]); $c.Dirty(); $sw.Restart(); $c.Calculate(); Log ("   cell {0}!{1} Calculate_s={2:N3}  f={3}" -f $probe[0], $probe[1], $sw.Elapsed.TotalSeconds, ([string]$c.Formula).Substring(0,[math]::Min(60,([string]$c.Formula).Length)))
    }
    }
    # editing scenarios
    $wb.Sheets('Spend1').Range('F3').Value2 = 123; $sw.Restart(); $xl.Calculate(); Log ("   scenario edit one Spend1 cell -> Application.Calculate_s={0:N2}" -f $sw.Elapsed.TotalSeconds)
    $p.Range('R6').Value2 = [double]([datetime]'2026-12-30').ToOADate(); $sw.Restart(); $xl.Calculate(); Log ("   scenario change R6 -> Application.Calculate_s={0:N2}" -f $sw.Elapsed.TotalSeconds)
    $wb.Sheets('MonthlyReport').Range('G4').Value2 = 10; $sw.Restart(); $xl.Calculate(); Log ("   scenario change G4 -> Application.Calculate_s={0:N2}" -f $sw.Elapsed.TotalSeconds)
    $wb.Sheets('MonthlyReport').Range('G4').Value2 = 11; $xl.Calculate()
  }
  $wb.Close($false); $dummy.Close($false)
  Log "done"
} catch { Log ("ERROR: " + $_.Exception.Message + " @ " + $_.InvocationInfo.ScriptLineNumber) }
finally {
  try { $xl.Quit() } catch {}
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
  Start-Sleep -Seconds 2
  foreach ($p2 in $mine) { Stop-Process -Id $p2 -ErrorAction SilentlyContinue }
}
