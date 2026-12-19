# Reports what Windows says is playing, as one JSON line per change, and takes
# play/next/previous commands on stdin. Exits when Rightcast closes stdin.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
$out = New-Object System.IO.StreamWriter ([Console]::OpenStandardOutput()), $utf8
$out.AutoFlush = $true
$in = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), $utf8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1
} | Select-Object -First 1

function Wait-Op($op, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(3000)) { throw 'Timed out' }
  $task.Result
}

function Read-Thumb($ref) {
  if ($null -eq $ref) { return $null }
  try {
    $stream = Wait-Op ($ref.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $net = $asStream.Invoke($null, @($stream))
    $mem = New-Object System.IO.MemoryStream
    $net.CopyTo($mem)
    $net.Dispose()
    if ($mem.Length -eq 0 -or $mem.Length -gt 4MB) { return $null }
    $type = $stream.ContentType
    if ($type -notlike 'image/*') { $type = 'image/png' }
    'data:' + $type + ';base64,' + [Convert]::ToBase64String($mem.ToArray())
  } catch { $null }
}

$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$propType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$manager = Wait-Op ($mgrType::RequestAsync()) $mgrType

$last = ''; $track = ''; $thumb = $null; $thumbAge = 0
$line = $in.ReadLineAsync()

while ($true) {
  $session = $null
  try { $session = $manager.GetCurrentSession() } catch { }

  if ($line.Wait(1000)) {
    if ($null -eq $line.Result) { exit }
    if ($session) {
      try {
        switch ($line.Result) {
          'toggle' { [void](Wait-Op ($session.TryTogglePlayPauseAsync()) ([bool])) }
          'next'   { [void](Wait-Op ($session.TrySkipNextAsync()) ([bool])) }
          'prev'   { [void](Wait-Op ($session.TrySkipPreviousAsync()) ([bool])) }
        }
        Start-Sleep -Milliseconds 150
      } catch { }
    }
    $line = $in.ReadLineAsync()
  }

  try {
    if (-not $session) {
      $track = ''; $thumb = $null
      $msg = '{"active":false}'
    } else {
      $p = Wait-Op ($session.TryGetMediaPropertiesAsync()) $propType
      $t = $session.GetTimelineProperties()
      $info = $session.GetPlaybackInfo()
      $key = $session.SourceAppUserModelId + '|' + $p.Title + '|' + $p.Artist
      # Cover art often arrives a moment after the title, so look again a few times.
      if ($key -ne $track) { $track = $key; $thumbAge = 0; $thumb = $null }
      if ($thumbAge -lt 5) {
        $found = Read-Thumb $p.Thumbnail
        if ($found) { $thumb = $found }
        $thumbAge++
      }
      $msg = [ordered]@{
        active   = $true
        title    = $p.Title
        artist   = $p.Artist
        playing  = ($info.PlaybackStatus.ToString() -eq 'Playing')
        position = [math]::Round($t.Position.TotalSeconds, 1)
        duration = [math]::Round(($t.EndTime - $t.StartTime).TotalSeconds, 1)
        at       = $t.LastUpdatedTime.ToUnixTimeMilliseconds()
        thumb    = $thumb
      } | ConvertTo-Json -Compress
    }
    if ($msg -ne $last) { $last = $msg; $out.WriteLine($msg) }
  } catch { }
}
