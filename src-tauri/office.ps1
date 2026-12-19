$kind = 'EXTENSION'
$name = @{docx='Word'; xlsx='Excel'; pptx='PowerPoint'}[$kind]
$process = @{docx='WINWORD'; xlsx='EXCEL'; pptx='POWERPNT'}[$kind]
if (Get-Process -Name $process -ErrorAction SilentlyContinue) { throw 'Office is already in use. Close it before exporting.' }
$file = Join-Path $pwd "copy.$kind"
$pdf = Join-Path $pwd 'export.pdf'
$spec = Get-Content -Raw -LiteralPath (Join-Path $pwd 'spec.json') -Encoding UTF8 | ConvertFrom-Json
$edit = @($spec.psobject.Properties | Where-Object { $_.MemberType -eq 'NoteProperty' }).Count -gt 0
$copy = Join-Path $pwd "revised.$kind"
$app = $null
$doc = $null
try {
  $app = New-Object -ComObject "$name.Application"
  $app.AutomationSecurity = 3
  switch ($kind) {
    'xlsx' {
      $app.DisplayAlerts = $false
      $app.EnableEvents = $false
      $doc = $app.Workbooks.Open($file,0,$true)
      $sheet = $doc.Worksheets.Item(1)
      if ($edit) {
        if ($spec.cell -cnotmatch '^[A-Z]{1,2}[1-9][0-9]{0,3}$' -or $spec.sum -cnotmatch '^[A-Z]{1,2}[1-9][0-9]{0,3}:[A-Z]{1,2}[1-9][0-9]{0,3}$') {throw 'Invalid address'}
        $target=$sheet.Range([string]$spec.cell)
        $source=$sheet.Range([string]$spec.sum)
        if ($source.CountLarge -gt 100000 -or $null -ne $app.Intersect($source,$target)) {throw 'Invalid range'}
        $expected=$app.WorksheetFunction.Sum($source)
        $target.Formula="=SUM($($spec.sum))"
        $target.Calculate()
        if ($target.Value2 -ne $expected) {throw 'Unexpected cell value'}
        if ($spec.chart) {
          if ($spec.chart -cnotmatch '^[A-Z]{1,2}[1-9][0-9]{0,3}:[A-Z]{1,2}[1-9][0-9]{0,3}$') {throw 'Invalid chart'}
          $data=$sheet.Range([string]$spec.chart)
          if ($data.CountLarge -gt 5000) {throw 'Chart too large'}
          $chart=$sheet.ChartObjects().Add($data.Left+$data.Width+12,10,360,240).Chart
          $chart.ChartType=51
          $chart.SetSourceData($data)
        }
        $doc.SaveAs($copy,51)
        Write-Output "Verified SUM in $($spec.cell)"
      } else { $sheet.UsedRange.Calculate() }
      $sheet.ExportAsFixedFormat(0,$pdf)
    }
    'docx' {
      $app.DisplayAlerts = 0
      $doc = $app.Documents.Open($file,$false,$true,$false)
      if ($edit) {
        $doc.TrackRevisions=$true
        if ($spec.find) {
          $range=$doc.Content
          $idx=$range.Text.IndexOf([string]$spec.find,[StringComparison]::Ordinal)
          if ($idx -lt 0) {throw 'Text not found'}
          $match=$doc.Range($idx,($idx+([string]$spec.find).Length))
          if ($match.Text -cne [string]$spec.find) {throw 'Unexpected range'}
          $match.Text=[string]$spec.replace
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
        }
        if (!$doc.Revisions.Count) {throw 'Missing revision'}
        $doc.SaveAs2($copy,16)
        Write-Output "Revisions $($doc.Revisions.Count)"
      }
      $doc.ExportAsFixedFormat($pdf,17)
    }
    'pptx' {
      $doc = $app.Presentations.Open($file,-1,0,0)
      $changed=0
      if ($edit -and !$spec.find){throw 'Missing text'}
      foreach($slide in $doc.Slides) {
        foreach ($shape in $slide.Shapes) {
          if ($shape.HasTextFrame -and $shape.TextFrame.HasText) {
            $text=$shape.TextFrame.TextRange
            if ($edit -and $text.Text.Contains([string]$spec.find)){
              $text.Text=$text.Text.Replace([string]$spec.find,[string]$spec.replace)
              $changed++
            }
            if ($text.BoundHeight -gt $shape.Height -or $text.BoundWidth -gt $shape.Width -or $text.BoundLeft -lt 0 -or $text.BoundTop -lt 0 -or ($text.BoundLeft+$text.BoundWidth) -gt $doc.PageSetup.SlideWidth -or ($text.BoundTop+$text.BoundHeight) -gt $doc.PageSetup.SlideHeight){
              Write-Output "Check text bounds on slide $($slide.SlideIndex)"
            }
          }
        }
      }
      if ($edit) {
        if (!$changed) {throw 'Text not found'}
        $doc.SaveCopyAs($copy,24)
      }
      $doc.SaveCopyAs($pdf,32)
      foreach($slide in $doc.Slides) {
        $slide.Export((Join-Path $pwd "slide$($slide.SlideIndex).png"),'PNG',1280,720)
      }
      Write-Output $doc.Slides.Count
    }
  }
} finally {
  if ($doc) {
    if ($kind -eq 'pptx') { $doc.Saved=-1; $doc.Close() } else { $doc.Close($false) }
  }
  if ($app) { $app.Quit() }
}
