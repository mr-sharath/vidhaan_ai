#Requires -Version 5.1
<#
.SYNOPSIS
    Wire the gstack checkout into OpenCode for this repository.

.DESCRIPTION
    Creates a repo-local gstack runtime root (.opencode/skills/gstack), regenerates
    the /gstack-* slash commands from the rendered OpenCode skill docs, and makes
    sure opencode.json points OpenCode at the rendered skills.

    The gstack checkout itself lives outside the repository
    (%USERPROFILE%\.gstack\repos\gstack) so the repo stays clean of vendored
    sources. Windows cannot create file symlinks without admin rights, so the
    runtime root uses directory junctions (which git cannot represent) plus real
    file copies for the handful of files the runtime needs.

    Run this after updating the gstack checkout:

        cd $env:USERPROFILE\.gstack\repos\gstack
        git pull
        bun run build
        cd <this repo>
        powershell -ExecutionPolicy Bypass -File .opencode\gstack-sync.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .opencode\gstack-sync.ps1
#>
[CmdletBinding()]
param(
    [string]$GstackRoot = (Join-Path $env:USERPROFILE ".gstack\repos\gstack")
)

$ErrorActionPreference = "Stop"

$RepoRoot      = Split-Path -Parent $PSScriptRoot
$Rendered      = Join-Path $GstackRoot ".opencode\skills"
$RuntimeRoot   = Join-Path $RepoRoot ".opencode\skills\gstack"
$CommandsDir   = Join-Path $RepoRoot ".opencode\commands"
$ConfigFile    = Join-Path $RepoRoot "opencode.json"
$Gitignore     = Join-Path $RepoRoot ".gitignore"
$Marker        = "<!-- gstack-managed command (./setup --host opencode): edits are overwritten -->"

# Runtime directories linked into the runtime root (junctions).
$RuntimeDirs = @(
    "bin", "lib", "browse", "design", "make-pdf", "freeze", "careful", "review",
    "design-html", "extension", "crew", "digital-twin", "qa", "references",
    "scripts", "docs", "packs", "supabase", "plan-devex-review"
)
# Runtime files copied into the runtime root.
$RuntimeFiles = @("VERSION", "ETHOS.md")
# Rendered SKILL.md files copied into the runtime root (runtime skill refs).
$SkillCopies = @("gstack-upgrade", "office-hours", "plan-design-review", "document-release")

if (-not (Test-Path $Rendered)) {
    throw "gstack rendered skills not found at '$Rendered'. Build the checkout first: cd '$GstackRoot'; bun run build"
}

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-Utf8File {
    param([string]$Path, [string]$Content)
    [System.IO.File]::WriteAllText($Path, $Content, $Utf8NoBom)
}

# A junction must be removed as a link, never recursed into, or the external
# checkout's contents would be deleted.
function Remove-ExistingLink {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        & cmd /c rmdir "$Path" | Out-Null
    } else {
        Remove-Item -LiteralPath $Path -Recurse -Force
    }
}

function Get-SkillDescription {
    param([string]$Path)
    $lines   = Get-Content -LiteralPath $Path -Encoding UTF8
    $inFront = $false
    $block   = $false
    $desc    = $null
    foreach ($line in $lines) {
        if (-not $inFront) {
            if ($line -eq "---") { $inFront = $true }
            continue
        }
        if ($line -eq "---") { break }
        if ($block) {
            if ($line -match "^\s+(\S.*?)\s*$") { $desc = $Matches[1]; $block = $false }
            continue
        }
        if ($line -match "^description:\s*(.*)$") {
            $value = $Matches[1]
            if ($value -match "^[|>][-+]?\d*$") { $block = $true; continue }
            if ($value -match '^"(.*)"$') { $desc = $Matches[1] } else { $desc = $value }
        }
    }
    if ([string]::IsNullOrWhiteSpace($desc)) { $desc = "gstack skill" }
    $desc = $desc -replace "\\", "\\\\"
    $desc = $desc -replace '"', '\"'
    return $desc
}

Write-Host "gstack root : $GstackRoot"
Write-Host "repo        : $RepoRoot"

# ── 1. runtime root ───────────────────────────────────────────────────────────
New-Item -ItemType Directory -Force -Path $RuntimeRoot | Out-Null

foreach ($dir in $RuntimeDirs) {
    $target = Join-Path $GstackRoot $dir
    if (-not (Test-Path -LiteralPath $target)) { continue }
    $link = Join-Path $RuntimeRoot $dir
    Remove-ExistingLink $link
    New-Item -ItemType Junction -Path $link -Target $target | Out-Null
}

foreach ($file in $RuntimeFiles) {
    $source = Join-Path $GstackRoot $file
    if (Test-Path -LiteralPath $source) {
        Copy-Item -LiteralPath $source -Destination (Join-Path $RuntimeRoot $file) -Force
    }
}

# The checkout path, read by /gstack-upgrade to find the source tree.
Write-Utf8File -Path (Join-Path $RuntimeRoot ".source-path") -Content ($GstackRoot + "`n")

Copy-Item -LiteralPath (Join-Path $Rendered "gstack\SKILL.md") -Destination (Join-Path $RuntimeRoot "SKILL.md") -Force
foreach ($skill in $SkillCopies) {
    $source = Join-Path $Rendered "$skill\SKILL.md"
    if (-not (Test-Path -LiteralPath $source)) { continue }
    $dest = Join-Path $RuntimeRoot $skill
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item -LiteralPath $source -Destination (Join-Path $dest "SKILL.md") -Force
}
Write-Host "runtime root: $RuntimeRoot"

# ── 2. slash commands ─────────────────────────────────────────────────────────
New-Item -ItemType Directory -Force -Path $CommandsDir | Out-Null
$skills = Get-ChildItem -LiteralPath $Rendered -Directory |
    Where-Object { $_.Name -like "gstack*" -and (Test-Path -LiteralPath (Join-Path $_.FullName "SKILL.md")) } |
    Sort-Object Name

foreach ($skill in $skills) {
    $id   = $skill.Name
    $desc = Get-SkillDescription (Join-Path $skill.FullName "SKILL.md")
    # The skill ID is the path-derived directory name (gstack-review), not the
    # frontmatter name (review): OpenCode resolves skills by ID.
    $content = "---`n" +
        "description: `"$desc`"`n" +
        "agent: build`n" +
        "subagent: false`n" +
        "---`n" +
        "$Marker`n" +
        "Load the ``$id`` skill with the skill tool and follow its instructions.`n`n" +
        "`$ARGUMENTS`n"
    Write-Utf8File -Path (Join-Path $CommandsDir "$id.md") -Content $content
}
Write-Host ("commands    : {0} files in {1}" -f $skills.Count, $CommandsDir)

# ── 3. opencode.json ──────────────────────────────────────────────────────────
$skillsEntry = "~/.gstack/repos/gstack/.opencode/skills"
$config = [ordered]@{}
if (Test-Path -LiteralPath $ConfigFile) {
    $existing = $null
    try {
        $existing = Get-Content -LiteralPath $ConfigFile -Raw -Encoding UTF8 | ConvertFrom-Json
    } catch {
        Write-Warning "opencode.json could not be parsed; it will be rebuilt (a backup is kept as opencode.json.bak)."
        Copy-Item -LiteralPath $ConfigFile -Destination ($ConfigFile + ".bak") -Force
    }
    if ($existing) {
        foreach ($property in $existing.PSObject.Properties) { $config[$property.Name] = $property.Value }
    }
}
if (-not $config.Contains('$schema')) { $config['$schema'] = "https://opencode.ai/config.json" }
if (-not $config.Contains("skills")) { $config["skills"] = @() }
$skillList = @($config["skills"])
if ($skillList -notcontains $skillsEntry) { $skillList += $skillsEntry }
$config["skills"] = $skillList
# gstack's skills are bash scripts; the default Windows shell cannot run them.
if (-not $config.Contains("shell")) { $config["shell"] = "C:/Program Files/Git/bin/bash.exe" }
Write-Utf8File -Path $ConfigFile -Content (($config | ConvertTo-Json -Depth 10) + "`n")
Write-Host "config      : $ConfigFile"

# ── 4. .gitignore ─────────────────────────────────────────────────────────────
$ignoreLine = ".opencode/skills/gstack/"
if (Test-Path -LiteralPath $Gitignore) {
    $ignore = Get-Content -LiteralPath $Gitignore -Raw -Encoding UTF8
    if ($ignore -notmatch [regex]::Escape($ignoreLine)) {
        $suffix = if ($ignore.EndsWith("`n")) { "" } else { "`n" }
        Write-Utf8File -Path $Gitignore -Content ($ignore + $suffix + "`n# gstack runtime root (external checkout; refresh with .opencode/gstack-sync.ps1)`n" + $ignoreLine + "`n")
        Write-Host "gitignore   : added $ignoreLine"
    }
} else {
    Write-Utf8File -Path $Gitignore -Content ("$ignoreLine`n")
    Write-Host "gitignore   : created"
}

Write-Host ""
Write-Host "Done. Restart OpenCode (or run /reload), then try /gstack-review or /gstack-qa."
