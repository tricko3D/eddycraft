$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$sheet = [Console]::In.ReadToEnd() | ConvertFrom-Json
$document = New-Object System.Drawing.Printing.PrintDocument
$dialog = New-Object System.Windows.Forms.PrintDialog
$owner = New-Object System.Windows.Forms.Form
try {
    # The native print dialog belongs to a hidden-console subprocess. Give
    # it a real, foreground owner so it cannot disappear behind Protobo.
    $owner.ShowInTaskbar = $false
    $owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedToolWindow
    $owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
    $owner.Size = New-Object System.Drawing.Size(1, 1)
    $owner.Opacity = 0
    $owner.TopMost = $true
    $owner.Show()
    $owner.Activate()
    $document.DocumentName = $sheet.title
    $dialog.Document = $document
    $dialog.UseEXDialog = $true
    if ($dialog.ShowDialog($owner) -ne [System.Windows.Forms.DialogResult]::OK) { return }

    $page = $document.DefaultPageSettings
    $area = $page.PrintableArea
    $unitsToMm = 25.4 / 100
    $pageWidthMm = $page.Bounds.Width * $unitsToMm
    $pageHeightMm = $page.Bounds.Height * $unitsToMm
    $left = ($pageWidthMm - $sheet.width) / 2
    $top = ($pageHeightMm - $sheet.height) / 2
    $minX = $area.Left * $unitsToMm
    $minY = $area.Top * $unitsToMm
    $maxX = $area.Right * $unitsToMm
    $maxY = $area.Bottom * $unitsToMm
    # Allow the blank PDF margins to fall outside the printable area. Require
    # the board and calibration marks to stay inside it at true size.
    foreach ($mark in $sheet.marks) {
        if ($mark.kind -eq 'text') { continue }
        $x1 = $mark.x
        $y1 = $mark.y
        $x2 = $x1
        $y2 = $y1
        switch ($mark.kind) {
            'rect' { $x2 += $mark.width; $y2 += $mark.height }
            'circle' { $x1 -= $mark.radius; $y1 -= $mark.radius; $x2 += $mark.radius; $y2 += $mark.radius }
            'line' { $x2 = $mark.x2; $y2 = $mark.y2 }
        }
        if ($left+$x1 -lt $minX -or $top+$y1 -lt $minY -or $left+$x2 -gt $maxX -or $top+$y2 -gt $maxY) {
            throw 'The selected paper cannot fit this placement sheet at 100%. Choose larger paper.'
        }
    }

    $document.add_PrintPage({
        param($sender, $event)
        $graphics = $event.Graphics
        $graphics.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
        $graphics.TranslateTransform([single]($left-$event.PageSettings.HardMarginX*$unitsToMm),
            [single]($top-$event.PageSettings.HardMarginY*$unitsToMm))
        $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::Black)
        try {
            foreach ($mark in $sheet.marks) {
                if ($mark.kind -ne 'text') { $pen.Width = [Math]::Max(0.01, $mark.stroke) }
                switch ($mark.kind) {
                    'rect' { $graphics.DrawRectangle($pen,[single]$mark.x,[single]$mark.y,[single]$mark.width,[single]$mark.height) }
                    'line' { $graphics.DrawLine($pen,[single]$mark.x,[single]$mark.y,[single]$mark.x2,[single]$mark.y2) }
                    'circle' {
                        $x = [single]($mark.x-$mark.radius)
                        $y = [single]($mark.y-$mark.radius)
                        $diameter = [single](2*$mark.radius)
                        if ($mark.filled) { $graphics.FillEllipse([System.Drawing.Brushes]::Black,$x,$y,$diameter,$diameter) }
                        else { $graphics.DrawEllipse($pen,$x,$y,$diameter,$diameter) }
                    }
                    'text' {
                        $font = [System.Drawing.Font]::new('Arial',[single]($mark.size*72/25.4))
                        try {
                            $graphics.DrawString($mark.text,$font,[System.Drawing.Brushes]::Black,
                                [single]$mark.x,[single]($mark.y-$mark.size))
                        } finally { $font.Dispose() }
                    }
                }
            }
        } finally { $pen.Dispose() }
        $event.HasMorePages = $false
    })
    $document.Print()
} finally {
    $dialog.Dispose()
    $document.Dispose()
    $owner.Dispose()
}
