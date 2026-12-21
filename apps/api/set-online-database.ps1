# Saves the online database address in the git-ignored apps/api/.env.online, then tests it. Nothing is sent anywhere except to Supabase.
$ErrorActionPreference = 'Stop'
$file = Join-Path $PSScriptRoot '.env.online'
if (-not (Test-Path $file)) { Write-Host "Missing: $file" -ForegroundColor Red; exit 1 }

Write-Host "`nStep 1. In Supabase: Connect > Session pooler > copy the address."
$address = (Read-Host 'Paste the address here and press Enter').Trim().Trim('"').Trim("'")
# Only the server name and user matter here. Whatever stands in the password's place is ignored.
if ($address -notmatch '^postgres(?:ql)?://(postgres\.[a-z0-9]+):.*@([a-z0-9.-]+\.pooler\.supabase\.com):(\d+)/postgres') {
  Write-Host "`nThat is not the Session pooler address. It should contain 'pooler.supabase.com'. Nothing was saved." -ForegroundColor Red; exit 1
}
$user = $Matches[1]; $server = $Matches[2]; $port = $Matches[3]
if ($port -ne '5432') { Write-Host "`nThat is the Transaction pooler (port $port). Choose Session pooler, port 5432. Nothing was saved." -ForegroundColor Red; exit 1 }
$project = [regex]::Match((Get-Content $file -Raw), 'SUPABASE_URL=https://([a-z0-9]+)\.').Groups[1].Value
if ($user -ne "postgres.$project") { Write-Host "`nThat address belongs to a different Supabase project. Open the safesos project. Nothing was saved." -ForegroundColor Red; exit 1 }

Write-Host "`nStep 2. Type or paste the database password. Nothing shows while you type. That is normal."
$secret = Read-Host 'Database password' -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret))
if (-not $plain) { Write-Host "`nThe password was empty. Nothing was saved." -ForegroundColor Red; exit 1 }

$line = "DATABASE_URL=postgresql://${user}:$([Uri]::EscapeDataString($plain))@${server}:5432/postgres"
$text = foreach ($l in [IO.File]::ReadAllLines($file)) { if ($l.StartsWith('DATABASE_URL=')) { $line } else { $l } }
[IO.File]::WriteAllLines($file, [string[]]$text)
Write-Host "`nSaved. Testing the connection..."
Push-Location $PSScriptRoot
try { npm run --silent online -- check } finally { Pop-Location }
