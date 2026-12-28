# Use the installed .NET Framework providers without starting the WinForms event loop.
param([ValidateSet('Codex','Antigravity')][string]$Source, [string]$ExecutablePath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Web.Extensions
$exe = (Resolve-Path -LiteralPath $ExecutablePath).Path
$providers = [Reflection.Assembly]::LoadFile($exe).GetType('Providers', $true)
try {
    $rows = $providers.GetMethod('Read').Invoke($null, @([bool]($Source -eq 'Antigravity')))
    [Web.Script.Serialization.JavaScriptSerializer]::new().Serialize($rows)
} catch {
    $cause = $_.Exception.GetBaseException()
    if ($cause -is [IO.InvalidDataException] -or $cause -is [IO.FileNotFoundException]) {
        @{ error = $cause.Message } | ConvertTo-Json -Compress
    } else {
        @{ error = 'CLI query failed or timed out' } | ConvertTo-Json -Compress
    }
}
