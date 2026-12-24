# Changelog

All notable changes to OrsayCast are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Music: library tabs (albums, artists, songs, favorites, genres), album and audio playlist pages, music in search and
  home favorites, and an audio player with queue, shuffle and repeat. MP3 plays directly, other formats are transcoded
  to MP3.

## [1.0.4] - 2026-12-06

### Changed
- Surround sound is kept when the video has to be transcoded. AC3, E-AC3, DTS and AAC tracks up to 5.1 are now copied
  as is instead of being converted to AAC stereo. Other audio (TrueHD, 7.1, FLAC, Opus) becomes AC3 5.1, which the TV
  can pass to a receiver or soundbar over optical. *Maximum allowed audio channels* in the settings still limits this.

### Fixed
- Interlaced broadcast recordings (H.264 1080i50) were transcoded because the server counts their field rate (50)
  against the 30 fps limit. The limit now applies to progressive video only; the TV decodes 1080i itself.

## [1.0.3] - 2026-11-27

First fixes after testing on a real F series TV (2013).

### Added
- *Auto* video quality, now the default. Like jellyfin-web, the app downloads a short test file from the server
  (`/Playback/BitrateTest`) and uses 70% of the measured speed. The result is kept for an hour.
- The player reopens the stream once if the video stops moving for 45 seconds (for example, when the server
  fails to start transcoding). If that does not help, it shows an error instead of a black screen.
- The installer closes an older installer that is still running, so the TV gets the new version.
- Update instructions in the README.

### Changed
- Quality options match the hardware: from *1080p - 25 Mbps* down to *360p - 420 kbps*, labelled like
  jellyfin-web. The H.264 direct play limit is 25 Mbps, per Samsung's legacy *Player Specification*
  (H.264 BP/MP/HP, 1920×1080, up to 30 fps, Level 4.1). Higher saved values are lowered to 25 Mbps.
- Long seeks in directly played files restart the file at the target position instead of jumping inside it.
  Short seeks (up to one minute) still jump.
- *OK* on the progress bar applies the seek at once.

### Fixed
- The volume and mute buttons did not work during playback. The player now hands them back to the TV after every
  video start; if a key still reaches the app, the volume is changed through the TV's audio plugin.
- The play/pause button showed *play* after a seek while the video was already playing.
- *Connection failed* after seeking far with the progress bar. If the connection drops right after a seek, the
  stream is reopened at the same position.
- A stale frame could stay on screen after a seek because the player was stopped twice before starting.

## [1.0.0] - 2026-11-26

First public version.
