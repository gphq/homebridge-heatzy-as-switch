# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/).

## [2.1.2] - 2026-12-05

### Fixed
- When Heatzy servers could not be reached at startup (e.g. network not ready yet), the device stayed unavailable until the next polling `interval`. The plugin now tries again every 5s until the state is known, and when HomeKit asks for it. Only the first network error is logged, the next ones are visible in debug mode.
- The "no Heatzy token" error is no longer logged in addition to the login error.

## [2.1.1] - 2026-12-05

### Added
- This changelog.

### Changed
- Only the files needed by the plugin are published on npm.

## [2.1.0] - 2026-12-05

### Added
- Check of the required parameters (`name`, `username`, `password`, `did`) at startup, with a clear error message.
- The device id (`did`) is used as the serial number of the accessory.

### Changed
- A single login is shared by all the devices of a same Heatzy account.
- The Heatzy token is refreshed 60s before it expires, and forgotten when the server refuses it.
- Errors are always logged, with the HTTP status and the message returned by Heatzy. Main events are logged when `trace` is enabled, or when Homebridge runs in debug mode.
- Minimum polling `interval` is 10s.
- Code restructured (class, single helper for Heatzy requests, modes table).

### Fixed
- Requests to Heatzy servers time out after 10s, instead of waiting forever.
- Polling stops properly when Homebridge shuts down.

## [2.0.0] - 2026-12-05

### Added
- Homebridge v2 compatibility.
- Configuration from the Homebridge UI (`config.schema.json`).

### Changed
- **Breaking:** requires Homebridge `^1.8.0` or `^2.0.0`, and Node.js `^20.18.0`, `^22.10.0` or `^24.0.0`.
- HomeKit gets the last known state immediately, instead of waiting for a call to Heatzy servers.

### Fixed
- The "state has changed" trace was not displayed when the switch went from off to on.

## [1.1.0] - 2024-02-29

### Changed
- Removed the use of the deprecated Node.js `url` module.

## [1.0.0] - 2024-02-29

First version of this fork, published as `@gphq/homebridge-heatzy-as-switch-with-chinese-support`.

### Added
- Support of the modes returned in Chinese by some Heatzy devices.

Previous versions (up to 1.3.0) were published as [`homebridge-heatzy-as-switch`](https://github.com/AlainKaim/homebridge-heatzy-as-switch) by Alain Kaim.

[2.1.2]: https://github.com/gphq/homebridge-heatzy-as-switch/compare/v2.1.1...v2.1.2
[2.1.1]: https://github.com/gphq/homebridge-heatzy-as-switch/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/gphq/homebridge-heatzy-as-switch/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/gphq/homebridge-heatzy-as-switch/compare/1.1.0...v2.0.0
[1.1.0]: https://github.com/gphq/homebridge-heatzy-as-switch/releases/tag/1.1.0
