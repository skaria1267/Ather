$kind = 'EXTENSION'
$name = @{docx='Word'; xlsx='Excel'; pptx='PowerPoint'}[$kind]
$process = @{docx='WINWORD'; xlsx='EXCEL'; pptx='POWERPNT'}[$kind]
if (Get-Process -Name $process -ErrorAction SilentlyContinue) { throw 'Office is already in use. Close it before exporting.' }
$file = Join-Path $pwd "copy.$kind"
$pdf = Join-Path $pwd 'export.pdf'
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
      $sheet.UsedRange.Calculate()
      $sheet.ExportAsFixedFormat(0,$pdf)
    }
    'docx' {
      $app.DisplayAlerts = 0
      $doc = $app.Documents.Open($file,$false,$true,$false)
      $doc.ExportAsFixedFormat($pdf,17)
    }
    'pptx' {
      $doc = $app.Presentations.Open($file,-1,0,0)
      $doc.SaveAs($pdf,32)
      foreach($slide in $doc.Slides) {
        $slide.Export((Join-Path $pwd "slide$($slide.SlideIndex).png"),'PNG',1280,720)
      }
      Write-Output $doc.Slides.Count
    }
  }
} finally {
  if ($doc) {
    if ($kind -eq 'pptx') { $doc.Close() } else { $doc.Close($false) }
  }
  if ($app) { $app.Quit() }
}
