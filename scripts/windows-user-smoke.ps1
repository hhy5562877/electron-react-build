param([switch] $RunTests, [string] $NodePath)

$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
$admin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($RunTests) {
    if ($admin) { throw '当前用户安装回归必须在非提权进程运行' }
    $env:LOCALAPPDATA = [Environment]::GetFolderPath('LocalApplicationData')
    $env:APPDATA = [Environment]::GetFolderPath('ApplicationData')
    $env:USERPROFILE = [Environment]::GetFolderPath('UserProfile')
    $env:TEMP = Join-Path $env:LOCALAPPDATA 'Temp'
    $env:TMP = $env:TEMP
    New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
    Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
    & $NodePath --import tsx packages/nsis/smoke.mjs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & $NodePath native/smoke.mjs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & $NodePath native/lifecycle.mjs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & $NodePath --import tsx native/online-smoke.mjs
    exit $LASTEXITCODE
}

if ($env:GITHUB_ACTIONS -ne 'true' -or $env:ERB_HOSTED_RUNNER -ne 'github-hosted') {
    throw '仅限一次性 Windows 托管节点，本地请用 pnpm test:nsis 和 pnpm test:native'
}
$node = (Get-Command node.exe).Source
if (-not $admin) {
    & $PSCommandPath -RunTests -NodePath $node
    exit $LASTEXITCODE
}

# Hosted Windows runs the agent elevated. Keep the installer's privilege gate intact.
$name = 'erb' + [Guid]::NewGuid().ToString('N').Substring(0, 12)
$secret = ConvertTo-SecureString ('Aa1!' + [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))) -AsPlainText -Force
$user = New-LocalUser -Name $name -Password $secret
try {
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $user
    $cache = New-Item -ItemType Directory -Force -Path 'native/.cache'
    & icacls.exe $cache.FullName /grant "*$($user.SID.Value):(OI)(CI)M"
    if ($LASTEXITCODE -ne 0) { throw '临时构建目录不可写' }
    $credentials = [PSCredential]::new("$env:COMPUTERNAME\$name", $secret)
    $stdout = Join-Path $env:RUNNER_TEMP 'erb-install.log'
    $stderr = Join-Path $env:RUNNER_TEMP 'erb-install-error.log'
    $launch = @{
        FilePath = Join-Path $PSHOME 'pwsh.exe'
        ArgumentList = @('-NoProfile', '-NonInteractive', '-File', "`"$PSCommandPath`"", '-RunTests', '-NodePath', "`"$node`"")
        WorkingDirectory = $env:GITHUB_WORKSPACE
        WindowStyle = 'Hidden'
        Credential = $credentials
        LoadUserProfile = $true
        RedirectStandardOutput = $stdout
        RedirectStandardError = $stderr
    }
    $child = Start-Process @launch -PassThru -Wait
    Get-Content -LiteralPath $stdout, $stderr
    if ($child.ExitCode -ne 0) { throw "普通用户安装回归失败，退出码 $($child.ExitCode)" }
} finally {
    Remove-LocalUser -SID $user.SID
    $secret.Dispose()
}
