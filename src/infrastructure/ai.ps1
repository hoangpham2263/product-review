# Every AI call of the workflow, text or image, Codex or Antigravity, goes through Invoke-AI: one place picks the AI
# (Viết review / Tạo ảnh), its options and its log line, so a fix here holds for every AI. The prompt is the same for
# all of them; the AI core (core/ai/ai.ps1, loaded first by bootstrap.ps1) adds what one AI alone needs.
# Reads: $script:Config (TextBackend, ImageBackend, Model, ReasoningEffort, timeouts), $script:Batch.Dir.

# Text: the reply (also written to $ResultFile). Image: saved at $Output; $ResultFile holds the AI's reply or log.
function Invoke-AI([string]$PromptText, [string[]]$Images, [string]$ResultFile, [ValidateSet('text', 'image')][string]$Kind = 'text', [string]$Output = '', [switch]$NeedsVision) {
    $config = if ($script:Config) { $script:Config } else { @{} }
    $ai = if ($Kind -eq 'image') { if ($config.ImageBackend) { $config.ImageBackend } else { 'codex' } }
          elseif ($config.TextBackend -in @('antigravity', 'claude')) { $config.TextBackend }
          elseif ($config.TextBackend -eq 'muse' -and -not $NeedsVision) { 'muse' } else { 'codex' } # muse-chat cannot see pictures: a step that must look at the photo (-NeedsVision) goes to Codex
    $options = @{}
    if ($ai -eq 'codex') {
        $options = @{ WorkDir = $script:Batch.Dir; Model = $config.Model; Effort = $config.ReasoningEffort }
        $timeoutKey = if ($Kind -eq 'image') { 'ImageTimeoutSeconds' } else { 'AiTimeoutSeconds' }
        if ($config.ContainsKey($timeoutKey)) { $options.TimeoutSec = [int]$config[$timeoutKey] }
        if ($config.ContainsKey('AiReconnectTimeoutSeconds')) { $options.ReconnectSec = [Math]::Max(1, [int]$config.AiReconnectTimeoutSeconds) }
        if ($config.ContainsKey('AiRetryDelaySeconds')) { $options.RetryDelaySec = [int]$config.AiRetryDelaySeconds }
        if ($Kind -eq 'image') { $options.ReplyFile = $ResultFile }
    }
    Write-Host "  [AI] $Kind -> $((Get-HubAIProvider $ai).Name)"
    if ($Kind -eq 'text') { return Invoke-HubAI -Kind text -Ai $ai -Prompt $PromptText -Images $Images -Output $ResultFile -Options $options }
    $result = Invoke-HubAI -Kind image -Ai $ai -Prompt $PromptText -Images $Images -Output $Output -Options $options
    # Codex replies in words, already in $ResultFile.
    return [string]$result
}
