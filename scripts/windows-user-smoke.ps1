param([ValidateSet('nsis', 'host', 'lifecycle', 'online')] [string] $Stage, [string] $NodePath)

$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
$admin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($Stage) {
    if ($admin) { throw '当前用户安装回归必须在非提权进程运行' }
    $profileKey = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$($identity.User.Value)"
    $env:USERPROFILE = Get-ItemPropertyValue -LiteralPath $profileKey -Name ProfileImagePath
    $env:HOME = $env:USERPROFILE
    $env:USERNAME = $identity.Name.Split('\')[-1]
    $env:HOMEDRIVE = Split-Path -Qualifier $env:USERPROFILE
    $env:HOMEPATH = Split-Path -NoQualifier $env:USERPROFILE
    $env:LOCALAPPDATA = Join-Path $env:USERPROFILE 'AppData\Local'
    $env:APPDATA = Join-Path $env:USERPROFILE 'AppData\Roaming'
    $env:ELECTRON_BUILDER_CACHE = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache'
    $env:ELECTRON_CACHE = Join-Path $env:LOCALAPPDATA 'electron\Cache'
    $env:NPM_CONFIG_CACHE = Join-Path $env:LOCALAPPDATA 'npm-cache'
    $env:TEMP = Join-Path $env:LOCALAPPDATA 'Temp'
    $env:TMP = $env:TEMP
    New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
    Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
    switch ($Stage) {
        'nsis' { & $NodePath --import tsx packages/nsis/smoke.mjs }
        'host' { & $NodePath native/smoke.mjs }
        'lifecycle' { & $NodePath native/lifecycle.mjs }
        'online' { & $NodePath --import tsx native/online-smoke.mjs }
    }
    exit $LASTEXITCODE
}

if ($env:GITHUB_ACTIONS -ne 'true' -or $env:ERB_HOSTED_RUNNER -ne 'github-hosted') {
    throw '仅限一次性 Windows 托管节点，本地请用 pnpm test:nsis 和 pnpm test:native'
}
$node = (Get-Command node.exe).Source
$stages = @('nsis', 'host', 'lifecycle', 'online')
if (-not $admin) {
    foreach ($test in $stages) {
        & $PSCommandPath -Stage $test -NodePath $node
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    exit 0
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
    $launch = @{
        FilePath = Join-Path $PSHOME 'pwsh.exe'
        WorkingDirectory = $env:GITHUB_WORKSPACE
        WindowStyle = 'Hidden'
        Credential = $credentials
        LoadUserProfile = $true
    }
    foreach ($test in $stages) {
        Write-Output "正在执行 $test"
        $stdout = Join-Path $env:RUNNER_TEMP "erb-$test.log"
        $stderr = Join-Path $env:RUNNER_TEMP "erb-$test-error.log"
        $arguments = @('-NoProfile', '-NonInteractive', '-File', "`"$PSCommandPath`"", '-Stage', $test, '-NodePath', "`"$node`"")
        $child = Start-Process @launch -PassThru -ArgumentList $arguments -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $clock = [Diagnostics.Stopwatch]::StartNew()
        while (-not $child.WaitForExit(30000)) {
            Write-Output "$test 已运行 $([int]$clock.Elapsed.TotalSeconds) 秒"
            Get-Content -LiteralPath $stdout, $stderr -Tail 2
            if ($clock.Elapsed.TotalMinutes -ge 12) {
                $child.Kill($true)
                throw "$test 超时"
            }
        }
        $child.WaitForExit()
        Get-Content -LiteralPath $stdout, $stderr
        if ($child.ExitCode -ne 0) { throw "$test 失败，退出码 $($child.ExitCode)" }
    }
} finally {
    Remove-LocalUser -SID $user.SID
    $secret.Dispose()
}
