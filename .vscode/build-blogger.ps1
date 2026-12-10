$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$sourceDir = Join-Path $projectRoot 'TierList'
Set-Location $sourceDir

$html = [System.IO.File]::ReadAllText(
    (Join-Path $sourceDir 'UA天梯表網頁.html')
)

$files = @(
    'image-export.js',
    'main.js',
    'selection-codec.js',
    'selection.js',
    'style.css',
    'selection.css'
)

foreach ($file in $files) {
    $content = [System.IO.File]::ReadAllText((Join-Path $sourceDir $file))

    if ($file.EndsWith('.js')) {
        $old = '<script src="./' + $file + '"></script>'
        if ($content -match '</script') {
            throw "$file 包含 </script，無法直接內嵌"
        }
        $new = "<script>`n$content`n</script>"
    } else {
        $old = '<link href="./' + $file + '" rel="stylesheet" />'
        if ($content -match '</style') {
            throw "$file 包含 </style，無法直接內嵌"
        }
        $new = "<style>`n$content`n</style>"
    }

    if (-not $html.Contains($old)) {
        throw "找不到引用：$old"
    }
    $html = $html.Replace($old, $new)
}

$outputDir = Join-Path $projectRoot 'bin'
if (-not (Test-Path -LiteralPath $outputDir -PathType Container)) {
    New-Item -ItemType Directory -Path $outputDir | Out-Null
}
$output = Join-Path $outputDir 'Blogger用.html'
[System.IO.File]::WriteAllText(
    $output,
    $html,
    (New-Object System.Text.UTF8Encoding($false))
)
Write-Host "已產生：$output"