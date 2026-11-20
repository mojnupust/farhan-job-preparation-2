<#
.SYNOPSIS
    Registers a daily Windows Scheduled Task that runs `python main.py sync-all --db`
    for the LiveMCQ ingestor, so your database stays in sync automatically.

.USAGE
    Run once, from this folder, in an elevated PowerShell:
        .\scripts\register_daily_task.ps1

    To remove it later:
        Unregister-ScheduledTask -TaskName "FarhanMCQ-LiveMCQ-DailySync" -Confirm:$false
#>

param(
    [string]$TaskName = "FarhanMCQ-LiveMCQ-DailySync",
    [string]$Time = "03:30"
)

$ingestorDir = Split-Path -Parent $PSScriptRoot
$python = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $python) {
    Write-Error "python.exe not found on PATH. Install Python or activate your venv first."
    exit 1
}

$action = New-ScheduledTaskAction -Execute $python -Argument "main.py sync-all --db" -WorkingDirectory $ingestorDir
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -ExecutionTimeLimit (New-TimeSpan -Hours 6)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "Daily sync of LiveMCQ question sets into the Farhan MCQ database." -Force

Write-Output "Registered task '$TaskName' to run daily at $Time."
Write-Output "Run it immediately with: Start-ScheduledTask -TaskName '$TaskName'"
