# Changelog

All notable changes to this project are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).
The current version is in the `VERSION` file.

## [Unreleased]

## [1.0.0] - 2026-12-19

### Added
- Calculator (`/`): spec net worth and raid DPS for Barrow Deeps 10, Hyjal Summit 20 and Onyxia's Lair 40.
- Log checker (`/log.html`): per-player net worth for a boss kill from a WoW Forever Warcraft Logs report.
- Server that serves the pages and proxies the Warcraft Logs API with caching and rate limiting.
- Docker image and GitHub Actions workflow that builds and pushes it.
- Version number shown in the page footer, linked to this changelog.

### Changed
- License switched to PolyForm Noncommercial 1.0.0.

[Unreleased]: https://github.com/grizmin/forever-net-worth/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/grizmin/forever-net-worth/releases/tag/v1.0.0
