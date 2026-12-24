<p align="center"><img src="docs/logo.png" width="128" alt="OrsayCast logo"></p>

# OrsayCast — a Jellyfin client for Samsung Orsay Smart TVs (2011–2014)

**English** · [Русский](README.ru.md)

OrsayCast is a [Jellyfin](https://jellyfin.org) 10.9+/12.x client for old Samsung Smart TVs running the **Orsay** platform
(D, E, F and H series, 2011–2014). These TVs never got an official Jellyfin app and their browser is far too old for
jellyfin-web.

The goal is to look and behave like **jellyfin-web in TV layout**, as far as the 2012-era hardware allows: the same
Dark theme, Noto Sans, Material icons and the translations of jellyfin-web. Layout was matched against the real web
client by comparing computed styles. Under the hood everything is
hand-written ES5 for WebKit 535 and video goes through the TV's own `SAMSUNG-INFOLINK-PLAYER`.

> OrsayCast is an independent project and is **not affiliated with the Jellyfin project**.

| | |
|---|---|
| ![Home](docs/screenshots/home-en.png) | ![Item details](docs/screenshots/details-en.png) |
| ![Library](docs/screenshots/library-en.png) | ![Search](docs/screenshots/search-en.png) |

<sub>Screenshots show demo content with generated artwork.</sub>

## Features

- **Sign in** with user cards, user name and password (with *Remember me*), **Quick Connect**, or *Forgot password* (PIN).
- **Home** built from your server-side home screen sections (My media, Continue watching, Next up, Recently added…)
  and a *Favorites* tab.
- **Libraries** with the same tabs as jellyfin-web — Movies: Movies / Suggestions / Favorites / Collections / Genres;
  Shows: Shows / Suggestions / Upcoming / Genres / Networks / Episodes — paging, play all, shuffle, view, sort,
  filters and the A–Z picker.
- **Item pages**: poster, ratings, ends at, play / resume / trailer / shuffle, played & favorite, audio and subtitle
  selection, overview with *Show more*, tags, clickable genres / directors / writers / studios, seasons, episodes,
  cast & crew, more like this, and a *More* menu (media info, add to playlist, refresh metadata, delete).
- **People, studios and genres** pages with filmography.
- **Search** with an on-screen keyboard (layouts follow the UI language).
- **Player** with the jellyfin-web video OSD: seek, pause, skip lengths from your settings, audio/subtitle switching
  on the fly, text subtitles drawn over the video without transcoding, quality selection (*Auto* measures the connection, like jellyfin-web), favorite, *Up next*,
  play queue, progress reporting, automatic fallback to transcoding.
- **Music**: albums, artists, songs, favorites and genres, album and audio playlist pages, shuffle, repeat and a play
  queue. MP3 plays directly, other formats are transcoded to MP3 by the server.
- **Settings** like jellyfin-web: Profile (change password), Quick Connect (authorize another device), Display, Home,
  Playback, Subtitles. Values are stored where jellyfin-web stores them (server display preferences, user
  configuration, or locally), so settings made in the browser apply on the TV too.
- **53 languages** generated from jellyfin-web translations (Latin, Cyrillic and Greek scripts), with an *Auto* option.

Not yet: background music playback, photos, Live TV, books, SyncPlay, remote control, CJK/RTL languages.

## Supported TVs

Samsung Smart TVs with the Orsay platform: **D** (2011), **E** (2012), **F** (2013) and **H** (2014) series.
Development and testing were done with the official *Smart TV SDK 4.5* emulator (2013 / F series). Feedback from
real TVs of every year is very welcome — please open an issue with the model and firmware.

What plays directly and what is transcoded (F series limits):

| | Direct | Transcoded |
|---|---|---|
| Video | H.264 BP/MP/HP up to 1080p, level ≤ 4.1, ≤ 25 Mbps, 8-bit, ≤ 30 fps above 720p; MPEG-4 ASP/Xvid ≤ 8 Mbps; MPEG-2; VC-1; VP8 | HEVC, 10-bit, 1080p50/60, anything over the limits |
| Audio | AAC, MP3, AC3, E-AC3, DTS (DTS-HD plays its core), Vorbis, up to 5.1 | FLAC, Opus, TrueHD, 7.1 |
| Container | MKV, MP4/MOV, TS/M2TS, AVI, WebM | — |
| Subtitles | Text (SRT/ASS/VTT, embedded or external) — fetched as SRT and drawn by the client | Image-based (PGS, VobSub, DVB) are burned in |

Transcoding produces H.264 in MPEG-TS (progressive HTTP by default, HLS optional). The original audio track is kept
when the TV can play it; other audio becomes AC3 5.1, which the TV passes to a receiver over optical. Hardware
transcoding on the server is recommended. Use plain `http://` in your LAN: these TVs cannot negotiate modern TLS.

## Install

### With the installer (easiest)

Download the installer for your computer from the [latest release](../../releases/latest) (Windows, macOS or Linux)
and run it. One page opens in your browser (Ukrainian, Russian or English):

1. Type your Jellyfin server address — it is built into the app, so nobody has to type it with a remote.
   Leave it empty to enter it on the TV instead.
2. Follow the steps shown for your TV — the installer finds it in the network and picks the right series —
   and enter the big address shown on the page in *IP Setting*.
3. When the page says **Done!**, OrsayCast is on the TV.

On Linux, port 80 needs `sudo`. Without the page: `sudo ./orsaycast-installer-linux-amd64 -serve http://192.168.1.10:8096`.

### Updating

The TV does not replace an installed app on its own. To update:

1. Close the old installer if it is still running (newer installers close it themselves).
2. On the TV, delete OrsayCast, then switch the TV off and on again.
3. Run the new installer and do *Start App Sync* again.

The app version is shown at the bottom of *Settings*.

### Manually

Any web server on port 80 works: put `OrsayCast_<version>.zip` from the release next to a `widgetlist.xml` like this
and point the TV to it (the server address is then entered on the TV at first start):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<rsp stat="ok"><list><widget id="OrsayCast"><title>OrsayCast</title>
<compression size="ZIP_SIZE_IN_BYTES" type="zip"/>
<download>http://YOUR_PC_IP/OrsayCast_1.0.4.zip</download></widget></list></rsp>
```

On an **F series** TV: *Menu → Smart Features → Samsung Account → Log in* with user **develop** (no password),
then *Smart Hub → Apps → More Apps → Options → IP Setting* (your computer's IP) and *Start App Sync*.
**E series**: *Smart Hub → Tools → Log in* `develop` / `000000`, then *Tools → Settings → Development*.
**H series**: press and hold *OK* on any app. Detailed steps for every year are in the README of
[oherau/jellyfin-samsung-orsay-os](https://github.com/oherau/jellyfin-samsung-orsay-os).

## Building from source

The app is the `widget/` folder itself (HTML/CSS/ES5): zip its contents to get the widget package.
The installer is a single Go program with the widget embedded:

```bash
cp -r widget installer/widget && cd installer && go build -o orsaycast-installer .
```

## Credits

Platform tricks come from the original Orsay client by ChessDragon136
([jellyfin-archive/jellyfin-samsungtv](https://github.com/jellyfin-archive/jellyfin-samsungtv)) and its forks
(oherau, TemaSM). Styles, layout and translations are taken from [jellyfin-web](https://github.com/jellyfin/jellyfin-web).

## License

[GPL-2.0](LICENSE), like jellyfin-web, whose styles, layout and translations are used here. Fonts: Noto Sans (OFL),
Material Icons (Apache-2.0). The OrsayCast logo uses the Jellyfin colour gradient, which the
[Jellyfin branding guidelines](https://jellyfin.org/docs/general/contributing/branding/) permit; it does not use the
Jellyfin logo.
