[CmdletBinding()]
param(
    [string]$RepositoryUrl = "https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem.git",
    [string]$WorkDirectory = (Join-Path -Path (Get-Location).Path -ChildPath "pie-public-history-rewrite")
)

$ErrorActionPreference = "Stop"

function Invoke-Git {
    param(
        [Parameter(Mandatory = $true)]
        [string[]]$Arguments
    )

    $output = & git @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Git command failed (exit $LASTEXITCODE): git $($Arguments -join ' ')"
    }

    return $output
}

if ($RepositoryUrl -notmatch "^https://github\.com/[^/]+/[^/]+\.git$") {
    throw "RepositoryUrl must be a normal HTTPS GitHub .git URL without embedded credentials."
}

$null = Invoke-Git -Arguments @("--version")
$filterRepoVersion = & git filter-repo --version 2>$null
if ($LASTEXITCODE -ne 0) {
    throw "git-filter-repo is required. Install it using the official instructions before continuing."
}

$oldEmail = (Read-Host "Old email address to replace in commit metadata").Trim()
$newEmail = (Read-Host "Exact GitHub noreply email from Settings > Emails").Trim()

$emailPattern = "^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$"
if ($oldEmail -notmatch $emailPattern -or $newEmail -notmatch $emailPattern) {
    throw "Both addresses must be valid email addresses."
}
if ($oldEmail -ieq $newEmail) {
    throw "The old and new email addresses must be different."
}

$resolvedWorkDirectory = [System.IO.Path]::GetFullPath($WorkDirectory)
if (Test-Path -LiteralPath $resolvedWorkDirectory) {
    throw "WorkDirectory already exists. Choose a new empty path; the script will never overwrite an existing directory."
}

$parentDirectory = Split-Path -Parent $resolvedWorkDirectory
if (-not (Test-Path -LiteralPath $parentDirectory)) {
    New-Item -ItemType Directory -Path $parentDirectory -Force | Out-Null
}

$mirrorPath = Join-Path -Path $resolvedWorkDirectory -ChildPath "repository.git"
$mailmapPath = Join-Path -Path ([System.IO.Path]::GetTempPath()) -ChildPath ("pie-mailmap-" + [guid]::NewGuid().ToString("N"))
$refsBeforePath = Join-Path -Path $resolvedWorkDirectory -ChildPath "refs-before.txt"
$refsAfterPath = Join-Path -Path $resolvedWorkDirectory -ChildPath "refs-after.txt"
$filterOutputPath = Join-Path -Path $resolvedWorkDirectory -ChildPath "filter-repo-output.txt"
$reportPath = Join-Path -Path $resolvedWorkDirectory -ChildPath "rewrite-report.txt"

try {
    New-Item -ItemType Directory -Path $resolvedWorkDirectory | Out-Null

    # Git mailmap email-only form: <new-email> <old-email>.
    # The private mapping is kept outside the mirror and is removed in finally.
    $mailmapContent = "<$newEmail> <$oldEmail>" + [Environment]::NewLine
    [System.IO.File]::WriteAllText(
        $mailmapPath,
        $mailmapContent,
        [System.Text.UTF8Encoding]::new($false)
    )

    Write-Host "Cloning all advertised branches and tags into a disposable mirror..."
    $null = Invoke-Git -Arguments @("clone", "--mirror", $RepositoryUrl, $mirrorPath)

    $refsBefore = @(Invoke-Git -Arguments @("-C", $mirrorPath, "for-each-ref", "--format=%(refname)"))
    $refsBefore | Set-Content -LiteralPath $refsBeforePath -Encoding utf8

    if ($refsBefore.Count -eq 0) {
        throw "The mirror clone did not contain any refs. No rewrite was attempted."
    }

    Write-Host "Rewriting author, committer and annotated-tag identities with git-filter-repo $filterRepoVersion..."
    $filterOutput = Invoke-Git -Arguments @("-C", $mirrorPath, "filter-repo", "--mailmap", $mailmapPath)
    $filterOutput | Set-Content -LiteralPath $filterOutputPath -Encoding utf8

    $refsAfter = @(Invoke-Git -Arguments @("-C", $mirrorPath, "for-each-ref", "--format=%(refname)"))
    $refsAfter | Set-Content -LiteralPath $refsAfterPath -Encoding utf8

    $missingRefs = @($refsBefore | Where-Object { $_ -notin $refsAfter })
    $addedRefs = @($refsAfter | Where-Object { $_ -notin $refsBefore })
    if ($missingRefs.Count -gt 0 -or $addedRefs.Count -gt 0) {
        throw "The ref names changed unexpectedly. Review refs-before.txt and refs-after.txt; do not push this mirror."
    }

    $commitEmails = @(Invoke-Git -Arguments @("-C", $mirrorPath, "log", "--all", "--format=%ae%n%ce"))
    $remainingCommitMatches = @($commitEmails | Where-Object { $_.Trim() -ieq $oldEmail })

    $taggerEmails = @(Invoke-Git -Arguments @("-C", $mirrorPath, "for-each-ref", "--format=%(taggeremail)", "refs/tags"))
    $remainingTaggerMatches = @($taggerEmails | Where-Object { $_ -match [regex]::Escape($oldEmail) })

    if ($remainingCommitMatches.Count -gt 0 -or $remainingTaggerMatches.Count -gt 0) {
        throw "The old email still appears in commit or tagger metadata. Do not push this mirror."
    }

    $branchCount = @($refsAfter | Where-Object { $_ -like "refs/heads/*" }).Count
    $tagCount = @($refsAfter | Where-Object { $_ -like "refs/tags/*" }).Count
    $report = @(
        "PIE public history rewrite preparation",
        "Created: $(Get-Date -Format o)",
        "git-filter-repo: $filterRepoVersion",
        "Fetched refs: $($refsBefore.Count)",
        "Branches: $branchCount",
        "Tags: $tagCount",
        "Ref names preserved: yes",
        "Old email absent from author/committer metadata: yes",
        "Old email absent from annotated-tag metadata: yes",
        "Remote push performed: no",
        "GitHub refs, branches, pull requests and repository visibility changed: no",
        "",
        "Review refs-before.txt, refs-after.txt and filter-repo-output.txt before any separately approved cutover."
    )
    $report | Set-Content -LiteralPath $reportPath -Encoding utf8

    Write-Host ""
    Write-Host "Local rewritten mirror prepared successfully:" -ForegroundColor Green
    Write-Host $mirrorPath
    Write-Host "Report: $reportPath"
    Write-Host "No remote push or GitHub setting change was performed."
    Write-Host "Keep this mirror private. Review all reports before a separately approved cutover."
}
finally {
    if (Test-Path -LiteralPath $mailmapPath) {
        Remove-Item -LiteralPath $mailmapPath -Force -ErrorAction SilentlyContinue
    }
}
