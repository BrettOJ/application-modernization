$ErrorActionPreference='Stop'
# Run from the repository root. The stub handles every gh invocation.
$seen = [Collections.Generic.List[string]]::new()
$existing = @()
$targetType='branch'
function Invoke-TestGitHubCommand {
    $call = $args -join ' '
    $seen.Add($call)
    $global:LASTEXITCODE=0
    switch -Regex ($call) {
        'actions/variables' { return '{"variables":[{"name":"SAMPLE_ORDERS_IMAGE","value":"demo/sample"},{"name":"DOCKERHUB_USERNAME","value":"demo"},{"name":"GITOPS_REPOSITORY","value":"BrettOJ/application-gitops"}]}' }
        'application-catalog$' { return '{"private":false}' }
        'environments\?per_page' { return (@{total_count=$existing.Count;environments=$existing}|ConvertTo-Json -Compress) }
        '--method PUT' { $body = $input | ConvertFrom-Json
            if ($body.deployment_branch_policy.custom_branch_policies -ne $true -or $body.deployment_branch_policy.protected_branches -ne $false) {throw 'Unexpected environment policy'}
            return }
        '--method POST.*name=main.*type=branch' { return }
        'deployment-branch-policies$' { return (@{total_count=1;branch_policies=@(@{name="main";type=$targetType})}|ConvertTo-Json -Compress) }
        'environments/modernization-(publish|gitops)$' { return '{"deployment_branch_policy":{"custom_branch_policies":true}}' }
        Default { throw "Unexpected call $call" }
    }
}
Set-Alias -Name 'gh' -Value Invoke-TestGitHubCommand -Scope Local
if ((Get-Command gh).Definition -ne 'Invoke-TestGitHubCommand') { throw 'Test stub missing' }
& ./scripts/configure-pilot.ps1 -CreateEnvironments
if (@($seen | Where-Object {$_ -match '--method'}).Count -ne 4) { throw 'Expected four creation calls' }
$existing=@(@{name='modernization-publish'},@{name='modernization-gitops'})
$seen.Clear()
& ./scripts/configure-pilot.ps1 -CreateEnvironments
if (@($seen | Where-Object {$_ -match '--method'}).Count -gt 0) {throw 'Changed existing environment'}
$targetType='tag'
try { & ./scripts/configure-pilot.ps1 -SetSecrets; throw 'Unexpected success' } catch {if($_.Exception.Message -notlike '*must allow only*'){ throw }}
try { & ./scripts/configure-pilot.ps1 -Inventory -SetSecrets; throw 'Unexpected success' } catch {if($_.Exception.Message -notlike '*requires a private catalog*') {throw}}
if (@($seen | Where-Object {$_ -match 'secret set'}).Count) {throw 'Secret storage called'}
'4 simulated setup checks passed'
