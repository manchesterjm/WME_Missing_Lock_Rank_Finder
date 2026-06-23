# WME Missing Lock Rank Finder

Custom Waze Map Editor userscript: finds venues not locked to the appropriate rank per
**Colorado** standards (gas stations exactly rank 3, parks rank 3 keep-higher, natural
features/areas rank 4) with a green-highlight preview and auto-fix. Excludes RPPs (handled
by the RPP Auto-Fixer). Self-contained (no external `@require`).

Loaded in Tampermonkey via a small loader that `@require`s the raw file from this repo's
`master` branch, so it works on both Windows and CachyOS. Deploy a code change with `git push`.
