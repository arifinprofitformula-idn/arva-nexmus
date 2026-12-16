# Extracts the 4 official ARVA NEXMUS Tech Avatars (Siera, Arka, Lyra, Nova)
# into app/src/main/res/drawable-nodpi/ from either a local avatars/ folder
# or from c:\Users\busta\Downloads\Arva-Nexmus-Avatar-Tech.html.

param(
    [string]$HtmlReference = "$env:USERPROFILE\Downloads\Arva-Nexmus-Avatar-Tech.html",
    [string]$AvatarsFolder = "$PSScriptRoot\..\avatars"
)

$ErrorActionPreference = "Stop"
$outDir = Join-Path $PSScriptRoot "app\src\main\res\drawable-nodpi"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$names = @("Siera", "Arka", "Lyra", "Nova")
$synced = 0

if (Test-Path $AvatarsFolder) {
    foreach ($n in $names) {
        $slug = $n.ToLower()
        foreach ($ext in @("webp", "png", "jpg")) {
            $candidate = Join-Path $AvatarsFolder "$slug.$ext"
            if (Test-Path $candidate) {
                Copy-Item $candidate (Join-Path $outDir "avatar_$slug.$ext") -Force
                Write-Host "Copied $candidate -> avatar_$slug.$ext" -ForegroundColor Green
                $synced++
                break
            }
        }
    }
}

if ($synced -lt 4 -and (Test-Path $HtmlReference)) {
    Write-Host "Extracting official Tech Avatars from $HtmlReference ..." -ForegroundColor Cyan
    $content = Get-Content -Path $HtmlReference -Raw -Encoding UTF8
    foreach ($n in $names) {
        $slug = $n.ToLower()
        $pattern = '"' + $n + '":"data:image/webp;base64,([^"]+)"'
        $m = [regex]::Match($content, $pattern)
        if ($m.Success) {
            $bytes = [Convert]::FromBase64String($m.Groups[1].Value)
            $dest = Join-Path $outDir "avatar_$slug.webp"
            [IO.File]::WriteAllBytes($dest, $bytes)
            Write-Host "Extracted $n -> $dest ($($bytes.Length) bytes)" -ForegroundColor Green
            $synced++
        } else {
            Write-Warning "Avatar $n not found in HTML reference."
        }
    }
}

if ($synced -ge 4) {
    Write-Host "`nBerhasil! Semua 4 Tech Avatar (Siera, Arka, Lyra, Nova) siap di $outDir" -ForegroundColor Green
} else {
    Write-Warning "Hanya $synced avatar yang tersinkron. Pastikan folder avatars/ atau Arva-Nexmus-Avatar-Tech.html tersedia."
}
