# Guarda la llave de Anthropic (Claude) para GOMO IA SOLO en este servidor (AHASERVER).
# La llave se escribe aquí, sin que se vea en pantalla; nunca se pega en un chat, un correo ni en GitHub.
# Uso (PowerShell como administrador, en la carpeta del proyecto):
#   .\ops\guardar-llave-claude.ps1           -> pide la llave, la guarda y la prueba
#   .\ops\guardar-llave-claude.ps1 -Quitar   -> borra la llave: GOMO IA vuelve al modo básico
param([switch]$Quitar)
$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
$archivo = Join-Path $raiz "backend\.claude-api-key.txt"

if ($Quitar) {
  if (Test-Path $archivo) { Remove-Item $archivo -Force }
  Write-Host "Llave borrada. GOMO IA responde en modo básico (palabras clave)." -ForegroundColor Yellow
  exit 0
}

$seguro = Read-Host "Pega la llave de Anthropic (empieza por sk-ant-) y presiona Enter" -AsSecureString
$llave = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)).Trim()
if (-not $llave.StartsWith("sk-ant-")) { Write-Host "Eso no parece una llave de Anthropic (debe empezar por sk-ant-). No se guardó nada." -ForegroundColor Red; exit 1 }

# Prueba gratis: pide la lista de modelos (no consume tokens)
try {
  $r = Invoke-RestMethod -Uri "https://api.anthropic.com/v1/models?limit=100" -Headers @{ "x-api-key" = $llave; "anthropic-version" = "2023-06-01" } -TimeoutSec 30
  if (-not ($r.data | Where-Object { $_.id -eq "claude-opus-5-5" })) { Write-Host "La llave funciona, pero esta cuenta no tiene el modelo claude-opus-5-5." -ForegroundColor Yellow }
  Write-Host "La llave funciona." -ForegroundColor Green
} catch {
  Write-Host "Anthropic rechazó la llave o no hay conexión: $($_.Exception.Message). No se guardó nada." -ForegroundColor Red; exit 1
}

[IO.File]::WriteAllText($archivo, $llave, (New-Object Text.UTF8Encoding $false))
# Solo los administradores y el sistema (la tarea «aha home API» corre como SYSTEM) pueden leerla
$acl = New-Object Security.AccessControl.FileSecurity
$acl.SetAccessRuleProtection($true, $false)
foreach ($quien in @("BUILTIN\Administrators", "NT AUTHORITY\SYSTEM")) {
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($quien, "FullControl", "Allow")))
}
Set-Acl -Path $archivo -AclObject $acl
$llave = $null
Write-Host "Guardada en backend\.claude-api-key.txt (solo administradores). GOMO IA ya responde con Claude: no hace falta reiniciar." -ForegroundColor Green
