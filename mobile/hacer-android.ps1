# AHA HOME para Android: build en la nube de EAS.
#   .\hacer-android.ps1            → APK para instalar directo en los teléfonos del piloto (perfil preview)
#   .\hacer-android.ps1 -Tienda    → paquete para Google Play y envío a la pista de pruebas internas
#
# Cuenta de Expo: usa la llave de C:\Users\Administrator\claves-ahahome\expo-token.txt (la cuenta propia de AHA HOME).
# Si ese archivo no existe, usa la de anunciate (C:\Users\Administrator\APP FINANZAS\mobile\.expo-token.txt).
# El projectId de expo.dev se lee de C:\Users\Administrator\claves-ahahome\expo-project-id.txt si existe
# (o de la variable AHAHOME_EAS_PROJECT_ID). La llave nunca se escribe en el repositorio ni en un chat.
param([switch]$Tienda, [string]$Llave = "C:\Users\Administrator\claves-ahahome\expo-token.txt")
$env:Path = "C:\Program Files\nodejs;" + $env:Path
if (-not (Test-Path $Llave)) { $Llave = "C:\Users\Administrator\APP FINANZAS\mobile\.expo-token.txt" }
if (-not (Test-Path $Llave)) { Write-Host "ALTO: no encuentro la llave de Expo ($Llave)." -ForegroundColor Red; exit 1 }
$env:EXPO_TOKEN = (Get-Content $Llave -Raw).Trim()
$proyecto = "C:\Users\Administrator\claves-ahahome\expo-project-id.txt"
if (-not $env:AHAHOME_EAS_PROJECT_ID -and (Test-Path $proyecto)) { $env:AHAHOME_EAS_PROJECT_ID = (Get-Content $proyecto -Raw).Trim() }
$env:EAS_NO_VCS = "1"
$env:EAS_BUILD_NO_EXPO_GO_WARNING = "true"
Set-Location "C:\Users\Administrator\APP AHA HOME\mobile"
Write-Host "Cuenta de Expo: $Llave · proyecto: $(if ($env:AHAHOME_EAS_PROJECT_ID) { $env:AHAHOME_EAS_PROJECT_ID } else { 'sin projectId (correr eas init primero)' })"
if ($Tienda) {
  npx -y eas-cli@latest build --platform android --profile production --auto-submit --no-wait
} else {
  npx -y eas-cli@latest build --platform android --profile preview --no-wait
}
