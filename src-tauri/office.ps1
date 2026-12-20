$kind = 'EXTENSION'
$name = @{docx='Word'; xlsx='Excel'; pptx='PowerPoint'}[$kind]
$process = @{docx='WINWORD'; xlsx='EXCEL'; pptx='POWERPNT'}[$kind]
if (Get-Process -Name $process -ErrorAction SilentlyContinue) { throw 'Office is already in use' }
$file = Join-Path $pwd "copy.$kind"
$pdf = Join-Path $pwd 'export.pdf'
$spec = Get-Content -Raw -LiteralPath (Join-Path $pwd 'spec.json') -Encoding UTF8 | ConvertFrom-Json
$edit = @($spec.psobject.Properties | Where-Object { $_.MemberType -eq 'NoteProperty' }).Count -gt 0
$copy = Join-Path $pwd "revised.$kind"
$app = $null
$doc = $null
$report = [ordered]@{application=$name; warnings=@(); changes=0}
function Register-Window {
  try {
    $h = if ($kind -eq 'docx') { $doc.ActiveWindow.Hwnd } else { $app.Hwnd }
    if ($h) { [IO.File]::WriteAllText((Join-Path $pwd 'window.txt'),[string]$h) }
  } catch { Write-Output 'Window not yet available' }
}
function Get-Edits($item) {
  $list = @()
  if ($item.find) { $list += $item }
  if ($item.replacements) { $list += @($item.replacements) }
  if ($list.Count -gt 64) { throw 'Too many replacements' }
  foreach ($pair in $list) {
    if ($pair.find -isnot [string] -or !$pair.find.Length -or $pair.replace -isnot [string]) {throw 'Invalid replacement'}
    $pair
  }
}
function Get-Range([string]$address, [long]$limit) {
  if ($address -cnotmatch '^[A-Z]{1,2}[1-9][0-9]{0,4}(:[A-Z]{1,2}[1-9][0-9]{0,4})?$') {throw 'Invalid range'}
  $range = $sheet.Range($address)
  if ($range.CountLarge -gt $limit) {throw 'Range too large'}
  return ,$range
}
function Set-SlideText($shapes, $edits, $index) {
  foreach ($shape in $shapes) {
    if ($shape.Type -eq 6) { Set-SlideText $shape.GroupItems $edits $index; continue }
    if ($shape.HasTable -eq -1) {
      for ($r=1; $r -le $shape.Table.Rows.Count; $r++) {
        for ($c=1; $c -le $shape.Table.Columns.Count; $c++) {
          Set-SlideText @($shape.Table.Cell($r,$c).Shape) $edits $index
        }
      }
      continue
    }
    if ($shape.HasTextFrame -and $shape.TextFrame.HasText) {
      $text=$shape.TextFrame.TextRange
      foreach ($pair in $edits) {
        $raw=[string]$text.Text
        $at=$raw.LastIndexOf($pair.find,[StringComparison]::Ordinal)
        while ($at -ge 0) {
          $match=$text.Characters(($at+1),$pair.find.Length)
          if ($match.Text -cne $pair.find) {throw 'Unexpected slide range'}
          $match.Text=$pair.replace
          $report.changes++
          $raw=$raw.Substring(0,$at)
          $at=$raw.LastIndexOf($pair.find,[StringComparison]::Ordinal)
        }
      }
      $text=$shape.TextFrame.TextRange
      if ($text.BoundHeight -gt ($shape.Height+1) -or $text.BoundWidth -gt ($shape.Width+1) -or $text.BoundLeft -lt -1 -or $text.BoundTop -lt -1 -or ($text.BoundLeft+$text.BoundWidth) -gt ($doc.PageSetup.SlideWidth+1) -or ($text.BoundTop+$text.BoundHeight) -gt ($doc.PageSetup.SlideHeight+1)){
        $report.warnings+=@{slide=$index; shape=$shape.Id; issue='text_bounds'}
      }
    }
  }
}
try {
  $app = New-Object -ComObject "$name.Application"
  $app.AutomationSecurity = 3
  if ($kind -eq 'pptx') { $app.Visible=-1 } else { $app.Visible=$true }
  Register-Window
  switch ($kind) {
    'xlsx' {
      $app.EnableEvents=$false
      $doc=$app.Workbooks.Open($file,0,$true)
      if ($doc.Connections.Count -or $null -ne $doc.LinkSources(1)) {throw 'Linked data'}
      $sheet=if ($spec.sheet) { $doc.Worksheets.Item([string]$spec.sheet) } else { $doc.Worksheets.Item(1) }
      $report.sheet=[string]$sheet.Name
      $report.cells=@()
      if ($edit) {
        $formulas=@()
        if ($spec.cell) {$formulas+=@{cell=$spec.cell; range=$spec.sum; function='SUM'}}
        if ($spec.formulas) {$formulas+=@($spec.formulas)}
        if ($formulas.Count -gt 64) {throw 'Too many formulas'}
        foreach ($item in $formulas) {
          $target=Get-Range $item.cell 1
          $source=Get-Range $item.range 100000
          if ($null -ne $app.Intersect($source,$target)) {throw 'Circular formula'}
          $fn=[string]$item.function
          $expected=switch -CaseSensitive ($fn) {
            'SUM' {$app.WorksheetFunction.Sum($source)}
            'AVERAGE' {$app.WorksheetFunction.Average($source)}
            'COUNT' {$app.WorksheetFunction.Count($source)}
            'MAX' {$app.WorksheetFunction.Max($source)}
            'MIN' {$app.WorksheetFunction.Min($source)}
            default {throw 'Unsupported function'}
          }
          $target.Formula="=$fn($($item.range))"
          $target.Calculate()
          if ($target.Value2 -ne $expected) {throw 'Unexpected cell value'}
          $report.cells+=@{cell=$item.cell; formula=$target.Formula; value=$target.Value2}
          $report.changes++
        }
        if ($spec.chart) {
          $data=Get-Range $spec.chart 5000
          $chart=$sheet.ChartObjects().Add($data.Left+$data.Width+12,10,360,240).Chart
          $chart.ChartType=switch ($spec.chartType) {'line'{4} 'pie'{5} 'bar'{57} default{51}}
          $chart.SetSourceData($data)
          if ($spec.title) {$chart.HasTitle=$true; $chart.ChartTitle.Text=[string]$spec.title}
          $report.changes++
        }
        if (!$report.changes) {throw 'No edits'}
        foreach ($item in $report.cells) {
          $target=Get-Range $item.cell 1
          $target.Calculate()
          if ($target.Formula -ne $item.formula -or $target.Value2 -ne $item.value) {throw 'Conflicting edits'}
        }
        $doc.SaveAs($copy,51)
      } else { $sheet.UsedRange.Calculate() }
      $sheet.ExportAsFixedFormat(0,$pdf)
    }
    'docx' {
      $doc=$app.Documents.Open($file,$false,$true,$false)
      Register-Window
      if ($edit) {
        $doc.TrackRevisions=$true
        foreach ($pair in @(Get-Edits $spec)) {
          $range=$doc.Content
          $raw=[string]$range.Text
          $idx=if ($pair.all) { $raw.LastIndexOf($pair.find,[StringComparison]::Ordinal) } else { $raw.IndexOf($pair.find,[StringComparison]::Ordinal) }
          if ($idx -lt 0) {throw 'Text not found'}
          while ($idx -ge 0) {
            $match=$doc.Range($idx,($idx+$pair.find.Length))
            if ($match.Text -cne $pair.find) {throw 'Unexpected range'}
            $match.Text=$pair.replace
            $report.changes++
            if (!$pair.all) {break}
            $raw=$raw.Substring(0,$idx)
            $idx=$raw.LastIndexOf($pair.find,[StringComparison]::Ordinal)
          }
        }
        if ($spec.append) {
          $end=$doc.Content
          $end.InsertAfter("`r"+[string]$spec.append)
          $report.changes++
        }
        if ($spec.table) {
          $rows=$spec.table.Count
          $cols=$spec.table[0].Count
          if ($rows -gt 100 -or $cols -gt 15 -or !$cols) {throw 'Invalid table'}
          $end=$doc.Content
          $end.Collapse(0)
          $table=$doc.Tables.Add($end,$rows,$cols)
          for($r=0;$r -lt $rows;$r++){
            if ($spec.table[$r].Count -ne $cols) {throw 'Invalid row'}
            for($c=0;$c -lt $cols;$c++){$table.Cell(($r+1),($c+1)).Range.Text=[string]$spec.table[$r][$c]}
          }
          $report.changes++
        }
        $report.revisions=$doc.Revisions.Count
        if (!$report.changes -or !$report.revisions) {throw 'Missing revision'}
        $doc.SaveAs2($copy,16)
      }
      $doc.ExportAsFixedFormat($pdf,17)
    }
    'pptx' {
      $doc=$app.Presentations.Open($file,-1,0,-1)
      Register-Window
      if ($spec.slides) {
        if ($spec.slides.Count -gt 40) {throw 'Too many slides'}
        $original=$doc.Slides.Count
        foreach ($page in $spec.slides) {
          $idx=[int]$page.source
          if ($idx -lt 1 -or $idx -gt $original) { throw 'Invalid source slide' }
          $slide=$doc.Slides.Item($idx).Duplicate().Item(1)
          $slide.MoveTo($doc.Slides.Count)
          $report.changes++
        }
        for ($i=$original; $i -gt 0; $i--) { $doc.Slides.Item($i).Delete() }
      }
      if ($doc.Slides.Count -lt 1 -or $doc.Slides.Count -gt 40) {throw 'Invalid slide count'}
      $report.pages=$doc.Slides.Count
      foreach($slide in $doc.Slides) {
        $edits=@(Get-Edits $spec)
        if ($spec.slides) { $edits+=@(Get-Edits $spec.slides[($slide.SlideIndex-1)]) }
        $before=$report.changes
        Set-SlideText $slide.Shapes $edits $slide.SlideIndex
        if ($spec.slides -and $edits.Count -and $before -eq $report.changes) {throw 'Template placeholder missing'}
      }
      if ($edit) {
        if (!$report.changes) {throw 'Text not found'}
        $doc.SaveCopyAs($copy,24)
      }
      $doc.SaveCopyAs($pdf,32)
      $height=[int][Math]::Round(1280*$doc.PageSetup.SlideHeight/$doc.PageSetup.SlideWidth)
      if ($height -gt 4096 -or $height -lt 80) {throw 'Unsupported slide ratio'}
      foreach($slide in $doc.Slides) {
        $slide.Export((Join-Path $pwd "slide$($slide.SlideIndex).png"),'PNG',1280,$height)
      }
    }
  }
  [IO.File]::WriteAllText((Join-Path $pwd 'report.json'),($report | ConvertTo-Json -Depth 8 -Compress))
} finally {
  if ($doc) {
    if ($kind -eq 'pptx') { $doc.Saved=-1; $doc.Close() } else { $doc.Close($false) }
  }
  if ($app) {
    $open = switch ($kind) {'pptx' {$app.Presentations.Count} 'xlsx' {$app.Workbooks.Count} 'docx' {$app.Documents.Count} }
    if (!$open) { $app.Quit() }
  }
}
