# 本地预览：在 PowerShell 里运行 tools\serve.ps1，然后打开 http://localhost:8765
# Local preview. Only this folder is served, and only to this computer.
param([int]$Port = 8765)
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.svg'='image/svg+xml'; '.png'='image/png'; '.webmanifest'='application/manifest+json'; '.tex'='text/plain; charset=utf-8'; '.bib'='text/plain; charset=utf-8'; '.json'='application/json'; '.md'='text/plain; charset=utf-8' }
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/"); $l.Start()
Write-Output "http://localhost:$Port"
while ($l.IsListening) {
  $c = $l.GetContext()
  try {
    $rel = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/'); if (-not $rel -or $rel.EndsWith('/')) { $rel += 'index.html' }
    $f = [IO.Path]::GetFullPath((Join-Path $root $rel))
    if ($f.StartsWith($root + '\') -and [IO.File]::Exists($f)) {
      $b = [IO.File]::ReadAllBytes($f); $t = $types[[IO.Path]::GetExtension($f).ToLower()]; if (-not $t) { $t = 'application/octet-stream' }
      $c.Response.ContentType = $t; $c.Response.Headers.Add('Cache-Control', 'no-store'); $c.Response.ContentLength64 = $b.Length; $c.Response.OutputStream.Write($b, 0, $b.Length)
    } else { $c.Response.StatusCode = 404 }
  } catch { try { $c.Response.StatusCode = 500 } catch {} } finally { try { $c.Response.Close() } catch {} }
}
