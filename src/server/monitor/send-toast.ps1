$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Escape-XmlText([string]$text) {
    if ([string]::IsNullOrEmpty($text)) { return '' }
    $clean = [Regex]::Replace($text, '[\x00-\x08\x0B\x0C\x0E-\x1F]', '')
    return [System.Security.SecurityElement]::Escape($clean)
}

try {
    $b64 = $env:EZVIZ_TOAST_B64
    if ([string]::IsNullOrWhiteSpace($b64)) {
        throw 'Missing EZVIZ_TOAST_B64 environment variable.'
    }
    $jsonText = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64))
    $payload = $jsonText | ConvertFrom-Json
    if ($null -eq $payload) {
        throw 'Invalid JSON payload.'
    }

    $titleRaw = if ([string]::IsNullOrWhiteSpace([string]$payload.title)) { 'EZVIZ 监测中心' } else { [string]$payload.title }
    $titleXml = Escape-XmlText $titleRaw

    $bodyRaw = [string]$payload.body
    $lines = @()
    if (-not [string]::IsNullOrWhiteSpace($bodyRaw)) {
        $lines = @($bodyRaw -split "`r?`n" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | Select-Object -First 4)
    }
    $bodyXml = ($lines | ForEach-Object { "<text>$(Escape-XmlText $_)</text>" }) -join ''

    $urlRaw = [string]$payload.url
    $hasValidUrl = $urlRaw -match '^https?://'
    $escapedUrl = if ($hasValidUrl) { Escape-XmlText $urlRaw } else { '' }

    $toastOpen = if ($hasValidUrl) {
        "<toast activationType=`"protocol`" launch=`"$escapedUrl`" duration=`"short`">"
    } else {
        '<toast duration="short">'
    }
    $actionsXml = if ($hasValidUrl) {
        "<actions><action content=`"打开监测中心`" activationType=`"protocol`" arguments=`"$escapedUrl`" /></actions>"
    } else {
        ''
    }
    $audioXml = if ([bool]$payload.silent) {
        '<audio silent="true" />'
    } else {
        '<audio src="ms-winsoundevent:Notification.Default" />'
    }

    $toastXml = "$toastOpen<visual><binding template=`"ToastGeneric`"><text>$titleXml</text>$bodyXml</binding></visual>$actionsXml$audioXml</toast>"

    $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]

    $customAppId = if ([string]::IsNullOrWhiteSpace([string]$payload.appId)) { 'Ezviz.PrivateMonitor' } else { [string]$payload.appId }
    $appName = if ([string]::IsNullOrWhiteSpace([string]$payload.appName)) { 'EZVIZ 监测中心' } else { [string]$payload.appName }

    try {
        $aumidPath = "HKCU:\Software\Classes\AppUserModelId\$customAppId"
        if (-not (Test-Path -LiteralPath $aumidPath)) {
            New-Item -Path $aumidPath -Force | Out-Null
        }
        Set-ItemProperty -LiteralPath $aumidPath -Name 'DisplayName' -Value $appName -Type String
        Set-ItemProperty -LiteralPath $aumidPath -Name 'ShowInSettings' -Value 1 -Type DWord

        $notifSettingsPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\$customAppId"
        if (-not (Test-Path -LiteralPath $notifSettingsPath)) {
            New-Item -Path $notifSettingsPath -Force | Out-Null
        }
        Set-ItemProperty -LiteralPath $notifSettingsPath -Name 'ShowInActionCenter' -Value 1 -Type DWord
    } catch {
        # Best-effort per-user AUMID registration; continue to show toast.
    }

    $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xml.LoadXml($toastXml)
    $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
    $toast.Group = 'ezviz-monitor'

    $fallbackAppId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
    $usedAppId = $customAppId
    $notifier = $null
    try {
        $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($customAppId)
        $notifier.Show($toast)
    } catch {
        $usedAppId = $fallbackAppId
        $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($fallbackAppId)
        $notifier.Show($toast)
    }

    @{
        ok = $true
        appId = $usedAppId
        setting = [string]$notifier.Setting
    } | ConvertTo-Json -Compress
} catch {
    @{
        ok = $false
        error = $_.Exception.Message
    } | ConvertTo-Json -Compress
    exit 1
}
