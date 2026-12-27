# Strict $0 launcher for Cloud Skydive orchestrator (local Windows PowerShell).
# Never commits keys: create apps/orchestrator/.env from .env.example first.
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$EnvFile = Join-Path $Root "apps\orchestrator\.env"

if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            [System.Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
        }
    }
    Write-Host "Loaded env vars from $EnvFile" -ForegroundColor Cyan
} else {
    Write-Host "No apps/orchestrator/.env found — starting in $0 demo mode." -ForegroundColor Yellow
}

Set-Location (Join-Path $Root "apps\orchestrator")
$env:PYTHONPATH = "src"
python -m uvicorn cloud_skydive.main:app --host 127.0.0.1 --port 8000 --ws-ping-interval 30 --ws-ping-timeout 30
