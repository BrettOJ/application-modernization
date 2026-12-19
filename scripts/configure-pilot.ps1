# Run interactively from a trusted checkout. gh prompts for secrets with input hidden.
[CmdletBinding()]
param(
    [switch]$CreateEnvironments,
    [switch]$SetSecrets,
    [switch]$Inventory
)
$ErrorActionPreference = 'Stop'
$pilot = 'BrettOJ/application-modernization'
$catalog = 'BrettOJ/application-catalog'

function Get-PilotApiData([string]$Endpoint) {
    $json = gh api --hostname github.com $Endpoint
    if ($LASTEXITCODE -ne 0) { throw "Cannot read $Endpoint. Check gh auth status and the setup guide." }
    return ($json | ConvertFrom-Json)
}

function New-PilotEnvironment([string]$Name) {
    $endpoint = "repos/$pilot/environments/$Name"
    $body = @{deployment_branch_policy = @{protected_branches = $false; custom_branch_policies = $true}}
    $body | ConvertTo-Json -Compress | gh api --hostname github.com --method PUT $endpoint --input - --silent
    if ($LASTEXITCODE -ne 0) { throw "Could not create $Name. Check environment management permissions." }
    gh api --hostname github.com --method POST "$endpoint/deployment-branch-policies" -f name=main -f type=branch --silent
    if ($LASTEXITCODE -ne 0) { throw "Add a main branch rule to $Name in GitHub before continuing." }
    Write-Host "Created $Name with a main branch rule."
}

function Set-PromptedSecret([string]$Repo, [string]$Name, [string]$EnvironmentName) {
    if (-not $SetSecrets) { return }
    if ([Console]::IsInputRedirected) { throw 'Use an interactive terminal for secret entry.' }
    $options = @('secret', 'set', $Name, '--repo', "github.com/$Repo")
    if ($EnvironmentName) { $options += @('--env', $EnvironmentName) }
    Write-Host "Enter $Name for $Repo $EnvironmentName. This sets or replaces that secret."
    gh @options
    if ($LASTEXITCODE -ne 0) { throw "Could not set $Name" }
}

if ($Inventory) {
    if ($CreateEnvironments) { throw 'Environment setup applies only to the pilot.' }
    if ((Get-PilotApiData "repos/$catalog").private -ne $true) {
        throw 'Keep using sample mode. The real inventory requires a private catalog.'
    }
    Set-PromptedSecret $catalog 'INVENTORY_READ_TOKEN' ''
    Write-Host 'Catalog is private. Run Assess portfolio on main with scope catalog to check access.'
    return
}

$variables = (Get-PilotApiData "repos/$pilot/actions/variables").variables
foreach ($name in 'SAMPLE_ORDERS_IMAGE','DOCKERHUB_USERNAME','GITOPS_REPOSITORY') {
    $value = ($variables | Where-Object { $_.name -eq $name }).value
    if (-not $value) { throw "Missing Actions variable $name" }
    Write-Host "$name = $value"
}

$targets = [ordered]@{
    'modernization-publish' = 'DOCKERHUB_TOKEN'
    'modernization-gitops'  = 'GITOPS_TOKEN'
}
if ($CreateEnvironments) {
    $list = Get-PilotApiData "repos/$pilot/environments?per_page=100"
    if ($null -eq $list.total_count -or $list.total_count -ne @($list.environments).Count) {
        throw 'Cannot verify the full list of environments. Check the environment settings in GitHub.'
    }
    foreach ($name in $targets.Keys) {
        if ($list.environments.name -notcontains $name) { New-PilotEnvironment $name }
    }
}
foreach ($name in $targets.Keys) {
    $endpoint = "repos/$pilot/environments/$name"
    $policy = (Get-PilotApiData $endpoint).deployment_branch_policy
    if ($policy.custom_branch_policies -ne $true) { throw "Restrict $name to the main branch first." }
    $rules = Get-PilotApiData "$endpoint/deployment-branch-policies"
    $rule = @($rules.branch_policies)[0]
    if ($rules.total_count -ne 1 -or $rule.name -cne 'main' -or $rule.type -ne 'branch') {
        throw "$name must allow only the main branch, with no tag rules."
    }
    Write-Host "$name allows main only."
}
foreach ($name in $targets.Keys) { Set-PromptedSecret $pilot $targets[$name] $name }
Write-Host 'Run Sample orders pilot on main with check-access to verify both accounts.'
