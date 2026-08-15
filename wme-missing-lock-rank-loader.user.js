// ==UserScript==
// @name         WME Missing Lock Rank Finder (With Green Highlight)
// @namespace    http://tampermonkey.net/
// @version      2026.06.23.1
// @description  Scans for segments missing a lock rank and highlights them green. Loader stub; the real code loads from GitHub raw so it works on both OSes.
// @match        https://www.waze.com/*editor*
// @match        https://beta.waze.com/*editor*
// @require      https://raw.githubusercontent.com/manchesterjm/WME_Missing_Lock_Rank_Finder/master/wme-missing-lock-rank-finder.user.js?v=1.15.0
// @grant        none
// ==/UserScript==

// Stub loader — the real code loads via @require from the raw GitHub file above
// (replaces the dead Windows file:// loader, 2026-06-23).
// ⚠️ KNOWN LIMITATION carried from the reference: scan + highlight work, but the
// AUTO-FIX button still uses UpdateObject/MultiAction, removed in WME v2.354. It needs
// the same SDK migration the RPP fixer already got. Do not report fix-button failures
// as a regression — it has never worked post-2.354.
