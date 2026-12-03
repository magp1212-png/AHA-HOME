# AHA HOME: actualización de Expo (EAS Update). Manda los cambios de pantallas a los teléfonos SIN compilar una APK nueva.
#   .\hacer-actualizacion.ps1 -Mensaje "1.2.7: arreglo del inicio"            → teléfonos del piloto (APK preview)
#   .\hacer-actualizacion.ps1 -Mensaje "1.2.7: arreglo del inicio" -Tienda    → teléfonos con la app de Google Play
#
# Solo sirve para cambios de código de las pantallas (archivos .tsx/.ts de mobile/src). Si se agregó un módulo nativo,
# un permiso o un plugin, hay que subir runtimeVersion en app.config.js (nativo-2…) y compilar con .\hacer-android.ps1.
# Cada teléfono descarga la actualización al abrir la app y la usa la siguiente vez que la abre.
# Usa la misma llave de Expo y el mismo projectId que hacer-android.ps1. La llave nunca se escribe en el repositorio ni en un chat.
param([Parameter(Mandatory = $true)][string]$Mensaje, [switch]$Tienda, [string]$Llave = "C:\Users\Administrator\claves-ahahome\expo-token.txt")
$env:Path = "C:\Program Files\nodejs;" + $env:Path
if (-not (Test-Path $Llave)) { Write-Host "ALTO: no encuentro la llave de Expo ($Llave)." -ForegroundColor Red; exit 1 }
$env:EXPO_TOKEN = (Get-Content $Llave -Raw).Trim()
$proyecto = "C:\Users\Administrator\claves-ahahome\expo-project-id.txt"
if (-not $env:AHAHOME_EAS_PROJECT_ID -and (Test-Path $proyecto)) { $env:AHAHOME_EAS_PROJECT_ID = (Get-Content $proyecto -Raw).Trim() }
if (-not $env:AHAHOME_EAS_PROJECT_ID) { Write-Host "ALTO: falta el projectId de expo.dev ($proyecto)." -ForegroundColor Red; exit 1 }
# la actualización lleva la dirección del servidor dentro: la misma que usan las APK (eas.json)
$env:AHAHOME_API_URL = "https://api-home.aha-go.com"
$env:EAS_NO_VCS = "1"
Set-Location "C:\Users\Administrator\APP AHA HOME\mobile"
$canal = if ($Tienda) { "production" } else { "preview" }
Write-Host "Actualización para el canal «$canal» · proyecto $($env:AHAHOME_EAS_PROJECT_ID)"
npx -y eas-cli@latest update --channel $canal --environment $canal --platform android --message $Mensaje --non-interactive
