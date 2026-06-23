// ==UserScript==
// @name         WME Missing Lock Rank Finder (With Green Highlight)
// @namespace    http://tampermonkey.net/
// @version      1.15.0
// @description  Find venues not properly locked per Colorado standards. Gas stations: exactly rank 3. Parks: rank 3 (keep higher). Natural features/areas: rank 4. Auto-fix with green preview.
// @match        https://www.waze.com/*editor*
// @match        https://beta.waze.com/*editor*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // Sidebar tab reference
    let tabPaneRef = null;

    // Dictionary of <li> elements keyed by venueId, so we can highlight them later
    let listItemsByVenueId = {};

    // Keep track of the previously selected venue
    let oldSelection = null;

    /***************************************************
     * Category Groupings (abstracted)
     ***************************************************/

    // Government categories - anything government-related
    const governmentCategories = [
        "GOVERNMENT",
        "GOVERNMENT_BUILDING",
        "CITY_HALL",
        "COURTHOUSE",
        "POST_OFFICE",
        "FIRE_DEPARTMENT",
        "POLICE_STATION",
        "MILITARY",
        "AIRPORT"
    ];

    // Natural feature categories - outdoor/nature areas (rank 4 required)
    const naturalFeatureCategories = [
        "FOREST",
        "RIVER_STREAM",
        "SEA_LAKE_POOL",
        "CANAL",
        "SWAMP_MARSH",
        "ISLAND",
        "BEACH",
        "NATURE_PRESERVE"
    ];

    // Parks - rank 3 default, but keep higher if already set
    const parkCategories = [
        "PARK"
    ];

    // Gas stations - exactly rank 3 (down-lock if higher)
    const gasStationCategories = [
        "GAS_STATION"
    ];

    // Categories that require rank 4+ regardless of point/area
    const rank4Categories = [
        "HOSPITAL_URGENT_CARE",
        "STADIUM_ARENA",
        "COLLEGE_UNIVERSITY",
        "SCHOOL",
        "CHARGING_STATION",
        "BUS_STATION",
        "SHOPPING_CENTER"
    ];

    /***************************************************
     * 1. Initialize the script by registering a sidebar tab
     ***************************************************/
    function initializeScript() {
        try {
            console.log("Initializing Missing Lock Rank Finder script...");

            // Register a new sidebar tab
            const { tabLabel, tabPane } = W.userscripts.registerSidebarTab("missing-lock-rank");
            tabLabel.innerText = 'Lock Rank';
            tabLabel.title = 'Find Venues Not Locked to Rank 3';
            tabPane.innerHTML = '<h2>Scanning...</h2>';
            tabPaneRef = tabPane;

            // Wait until the tab pane is connected and the map data is loaded
            W.userscripts.waitForElementConnected(tabPane).then(() => {
                document.addEventListener("wme-map-data-loaded", findVenuesNotLockedToRank3);
                document.addEventListener("wme-ready", findVenuesNotLockedToRank3);
                findVenuesNotLockedToRank3();
            });

            // Listen for selection changes to highlight a venue as soon as it's fixed
            W.selectionManager.events.register("selectionchanged", null, onSelectionChanged);
        } catch (error) {
            console.error("Failed to initialize Missing Lock Rank Finder:", error);
        }
    }

    /***************************************************
     * 2. Utility to determine if a venue is "failing"
     *    (meaning it should appear in the list)
     ***************************************************/
    function isVenueFailing(v) {
        if (!v?.attributes) return false;

        // Skip RPPs entirely - handled by RPP Auto-Fixer
        if (v.attributes.categories && v.attributes.categories.includes("RESIDENCE_HOME")) return false;

        const lockRank = v.attributes.lockRank;
        const categories = v.attributes.categories || [];
        const isArea = v.isPoint ? !v.isPoint() : (v.attributes.geometry?.type === "Polygon");

        const isGovernment = categories.some(cat => governmentCategories.includes(cat));
        const isNaturalFeature = categories.some(cat => naturalFeatureCategories.includes(cat));
        const isPark = categories.some(cat => parkCategories.includes(cat));
        const isGasStation = categories.some(cat => gasStationCategories.includes(cat));
        const needsRank4 = categories.some(cat => rank4Categories.includes(cat));

        // Natural features should ALWAYS be areas - flag if point
        if (isNaturalFeature && !isArea) {
            return true; // Failing: natural feature is a point, should be area
        }

        // Parks should ALWAYS be areas - flag if point
        if (isPark && !isArea) {
            return true; // Failing: park is a point, should be area
        }

        // Natural features (areas) need rank 4+
        if (isNaturalFeature) {
            if (lockRank >= 3) return false;
            return true;
        }

        // Parks need rank 3+ (but keep higher if already set)
        if (isPark) {
            if (lockRank >= 2) return false; // rank 3 or higher is OK
            return true; // under rank 3, needs fixing
        }

        // Gas stations need exactly rank 3 (down-lock if higher)
        if (isGasStation) {
            if (lockRank === 2) return false; // exactly rank 3 is OK
            return true; // under or over rank 3, needs fixing
        }

        // Categories in rank4Categories always need rank 4+
        if (needsRank4) {
            if (lockRank >= 3) return false;
            return true;
        }

        // Government: areas need rank 4+, points need rank 3+
        if (isGovernment) {
            if (isArea) {
                if (lockRank >= 3) return false;
                return true;
            } else {
                if (lockRank >= 2) return false;
                return true;
            }
        }

        // All other area venues need rank 4+
        if (isArea) {
            if (lockRank >= 3) return false;
            return true;
        }

        // Default points: check completeness (name, address, external provider)
        const hasName = v.attributes.name && v.attributes.name.trim();
        const hasAddress = v.attributes.streetID && v.attributes.houseNumber;
        const hasExternalProvider = v.attributes.externalProviderIDs &&
            v.attributes.externalProviderIDs.length > 0;

        // If missing any required data, flag as failing
        if (!hasName || !hasAddress || !hasExternalProvider) {
            return true;
        }

        // If complete, check lock rank (should be exactly rank 3, lockRank === 2)
        // Under-locked (lockRank < 2) OR over-locked (lockRank > 2) = failing
        if (lockRank === 2) return false;

        return true;
    }

    /**
     * Determine the correct lock rank for a venue
     * Returns the lockRank value (0-5) or null if can't be determined
     */
    function getCorrectLockRank(v) {
        if (!v?.attributes) return null;

        const categories = v.attributes.categories || [];
        const isArea = v.isPoint ? !v.isPoint() : (v.attributes.geometry?.type === "Polygon");

        const isGovernment = categories.some(cat => governmentCategories.includes(cat));
        const isNaturalFeature = categories.some(cat => naturalFeatureCategories.includes(cat));
        const isPark = categories.some(cat => parkCategories.includes(cat));
        const isGasStation = categories.some(cat => gasStationCategories.includes(cat));
        const needsRank4 = categories.some(cat => rank4Categories.includes(cat));

        // Natural features need rank 4 (lockRank = 3)
        if (isNaturalFeature) {
            return 3;
        }

        // Parks need rank 3 (lockRank = 2), but keep higher if already set
        if (isPark) {
            // If already locked higher than rank 3, keep it
            if (v.attributes.lockRank > 2) {
                return null; // null = no change needed
            }
            return 2; // rank 3
        }

        // Gas stations need exactly rank 3 (lockRank = 2), down-lock if higher
        if (isGasStation) {
            return 2; // always rank 3
        }

        // rank4Categories need rank 4 (lockRank = 3)
        if (needsRank4) {
            return 3;
        }

        // Government: areas need rank 4, points need rank 3
        if (isGovernment) {
            return isArea ? 3 : 2;
        }

        // Other areas need rank 4 (lockRank = 3)
        if (isArea) {
            return 3;
        }

        // Regular points: target is rank 3 (lockRank = 2)
        const hasName = v.attributes.name && v.attributes.name.trim();
        const hasAddress = v.attributes.streetID && v.attributes.houseNumber;
        const hasExternalProvider = v.attributes.externalProviderIDs &&
            v.attributes.externalProviderIDs.length > 0;
        const isComplete = hasName && hasAddress && hasExternalProvider;

        // If complete, should be rank 3
        if (isComplete) {
            return 2;
        }

        // If incomplete but over-locked, we can still down-lock to rank 3
        if (v.attributes.lockRank > 2) {
            return 2;
        }

        // Incomplete and under-locked - can't auto-fix (needs data first)
        return null;
    }

    /**
     * Check if a venue's lock rank can be auto-fixed
     */
    function canAutoFixLockRank(v) {
        if (!v?.attributes) return false;

        const correctRank = getCorrectLockRank(v);
        if (correctRank === null) {
            console.log(`DEBUG: "${v.attributes.name || 'No Name'}" - correctRank is null (incomplete, needs data)`);
            return false;
        }

        // Check if lock rank actually needs changing
        if (v.attributes.lockRank === correctRank) {
            console.log(`DEBUG: "${v.attributes.name || 'No Name'}" - already at correct rank`);
            return false;
        }

        // Permission check:
        // - Need rank >= current lock to edit the venue
        // - Need rank >= target lock to set the new lock
        const userRank = W.loginManager.user?.attributes?.rank;
        if (userRank === undefined) {
            console.log(`DEBUG: "${v.attributes.name || 'No Name'}" - userRank undefined`);
            return false;
        }

        const currentLockRank = v.attributes.lockRank;
        const requiredRank = Math.max(currentLockRank, correctRank);

        const canFix = userRank >= requiredRank;
        if (!canFix) {
            console.log(`DEBUG: "${v.attributes.name || 'No Name'}" - No permission: userRank=${userRank + 1}, currentLock=${currentLockRank + 1}, correctRank=${correctRank + 1}, requiredRank=${requiredRank + 1}`);
        }

        return canFix;
    }

    /**
     * Fix a single venue's lock rank
     */
    function fixVenueLockRank(venue) {
        const correctRank = getCorrectLockRank(venue);
        if (correctRank === null) return false;

        try {
            const UpdateObject = require('Waze/Action/UpdateObject');
            const action = new UpdateObject(venue, { lockRank: correctRank });
            W.model.actionManager.add(action);
            console.log(`Fixed lock rank for "${venue.attributes.name || 'No Name'}": ${venue.attributes.lockRank + 1} → ${correctRank + 1}`);
            return true;
        } catch (error) {
            console.error("Error fixing venue lock rank:", error);
            return false;
        }
    }

    /**
     * Fix all venues that can be auto-fixed
     */
    function fixAllLockRanks() {
        const failingVenues = W.model.venues.getObjectArray().filter(isVenueFailing);
        const fixableVenues = failingVenues.filter(canAutoFixLockRank);

        if (fixableVenues.length === 0) {
            alert("No venues can be auto-fixed. Remaining issues require manual intervention (missing name, address, external link, or need to be converted to area).");
            return;
        }

        let fixedCount = 0;
        try {
            const UpdateObject = require('Waze/Action/UpdateObject');
            const MultiAction = require('Waze/Action/MultiAction');
            const actions = [];

            fixableVenues.forEach(venue => {
                const correctRank = getCorrectLockRank(venue);
                if (correctRank !== null && venue.attributes.lockRank !== correctRank) {
                    actions.push(new UpdateObject(venue, { lockRank: correctRank }));
                    fixedCount++;
                }
            });

            if (actions.length > 0) {
                W.model.actionManager.add(new MultiAction(actions));
                console.log(`Fixed ${fixedCount} venue lock ranks`);

                // Refresh the list
                findVenuesNotLockedToRank3();
            }
        } catch (error) {
            console.error("Error fixing lock ranks:", error);
            alert("Error occurred while fixing lock ranks. Check console for details.");
        }
    }

    /**
     * Get what's missing/wrong with a venue for display purposes
     */
    function getVenueIssues(v) {
        const issues = [];
        const categories = v.attributes.categories || [];
        const lockRank = v.attributes.lockRank;
        const isArea = v.isPoint ? !v.isPoint() : (v.attributes.geometry?.type === "Polygon");
        const isNaturalFeature = categories.some(cat => naturalFeatureCategories.includes(cat));
        const isPark = categories.some(cat => parkCategories.includes(cat));
        const isGasStation = categories.some(cat => gasStationCategories.includes(cat));
        const isGovernment = categories.some(cat => governmentCategories.includes(cat));
        const needsRank4 = categories.some(cat => rank4Categories.includes(cat));

        // Natural features should be areas
        if (isNaturalFeature && !isArea) {
            issues.push('P'); // P = should be Polygon/Area
        }

        // Parks should be areas
        if (isPark && !isArea) {
            issues.push('P'); // P = should be Polygon/Area
        }

        // Natural features need rank 4+
        if (isNaturalFeature) {
            if (lockRank < 3) {
                issues.push('L4');
            }
        }
        // Parks need rank 3+ (keep higher if already set)
        else if (isPark) {
            if (lockRank < 2) {
                issues.push('L'); // L = needs Lock rank 3
            }
            // If already rank 3 or higher, no issue
        }
        // Gas stations need exactly rank 3 (down-lock if higher)
        else if (isGasStation) {
            if (lockRank < 2) {
                issues.push('L'); // L = needs Lock rank 3
            } else if (lockRank > 2) {
                issues.push('H'); // H = lock too High, lower to rank 3
            }
        }
        // rank4Categories always need rank 4+
        else if (needsRank4) {
            if (lockRank < 3) {
                issues.push('L4');
            }
        }
        // Government: areas need rank 4+, points need rank 3+
        else if (isGovernment) {
            if (isArea) {
                if (lockRank < 3) {
                    issues.push('L4');
                }
            } else {
                if (lockRank < 2) {
                    issues.push('L');
                }
            }
        }
        // Other areas need rank 4+
        else if (isArea) {
            if (lockRank < 3) {
                issues.push('L4');
            }
        }
        // Regular points - check completeness and rank
        else {
            if (!v.attributes.name || !v.attributes.name.trim()) {
                issues.push('N'); // N = needs Name
            }
            if (!v.attributes.streetID || !v.attributes.houseNumber) {
                issues.push('A'); // A = needs Address
            }
            const hasExternalProvider = v.attributes.externalProviderIDs &&
                v.attributes.externalProviderIDs.length > 0;
            if (!hasExternalProvider) {
                issues.push('E'); // E = needs External provider
            }
            // Check lock rank for regular points (should be exactly rank 3)
            if (lockRank < 2) {
                issues.push('L'); // L = needs Lock rank 3 (under-locked)
            } else if (lockRank > 2) {
                issues.push('H'); // H = lock too High, lower to rank 3
            }
        }

        return issues;
    }

    /***************************************************
     * 3. Scan venues to find those not locked to rank 3
     ***************************************************/
    function findVenuesNotLockedToRank3() {
        try {
            if (!tabPaneRef) {
                console.error("Tab pane not available. Aborting scan.");
                return;
            }

            if (!W.model || !W.model.venues) {
                console.error("Waze data model not loaded.");
                tabPaneRef.innerHTML = '<p>Error: Waze data model not loaded.</p>';
                return;
            }

            console.log("Scanning for venues not locked to rank 3...");

            // Filter the list of failing venues
            const failingVenues = W.model.venues.getObjectArray().filter(isVenueFailing);

            console.log("Found failing venues:", failingVenues.length);
            displayFailingVenues(failingVenues);
        } catch (error) {
            console.error("Error during scanning for lock rank:", error);
            tabPaneRef.innerHTML = '<p>Error occurred while scanning.</p>';
        }
    }

    /***************************************************
     * 4. Display failing venues in the sidebar
     ***************************************************/
    function displayFailingVenues(venues) {
        listItemsByVenueId = {}; // reset dictionary

        if (!venues || venues.length === 0) {
            tabPaneRef.innerHTML = '<p>All venues appear to be properly locked and complete.</p>';
            return;
        }

        // Count how many can be auto-fixed
        const fixableCount = venues.filter(canAutoFixLockRank).length;

        // Add legend and button at top
        tabPaneRef.innerHTML = `
            <div style="margin-bottom:8px;">
                <button id="fix-lock-ranks-btn" style="padding:5px 10px; cursor:pointer; background:#4CAF50; color:white; border:none; border-radius:3px;">
                    Fix Lock Ranks (${fixableCount})
                </button>
            </div>
            <div style="font-size:11px; margin-bottom:8px; color:#666;">
                <b>Legend:</b> N=Name, A=Address, E=External, P=Area, L=Lock↑3, L4=Lock↑4, H=Lock↓3<br>
                <span style="color:limegreen; font-weight:bold;">Green</span> = will be auto-fixed
            </div>
            <ul style="padding-left:15px;"></ul>
        `;

        // Attach button click handler
        const fixBtn = tabPaneRef.querySelector("#fix-lock-ranks-btn");
        if (fixBtn) {
            fixBtn.addEventListener("click", fixAllLockRanks);
            if (fixableCount === 0) {
                fixBtn.disabled = true;
                fixBtn.style.background = "#ccc";
                fixBtn.style.cursor = "not-allowed";
            }
        }

        const ulElement = tabPaneRef.querySelector("ul");

        venues.forEach(venue => {
            try {
                // Determine display name
                let name = (venue.attributes.name && venue.attributes.name.trim());
                if (!name) {
                    if (venue.attributes.categories && venue.attributes.categories.includes("PARKING_LOT")) {
                        name = "unnamed parking lot";
                    } else {
                        name = "No Name";
                    }
                }

                // Convert the stored lockRank to the displayed lock level
                const displayLockLevel = (typeof venue.attributes.lockRank === 'number')
                    ? (venue.attributes.lockRank + 1)
                    : "?";

                // Get what's missing/wrong
                const issues = getVenueIssues(venue);
                const issueStr = issues.length > 0 ? ` -${issues.join('')}` : '';

                // Check if this venue can be auto-fixed
                const isFixable = canAutoFixLockRank(venue);

                // Create the list item
                const listItem = document.createElement("li");
                const link = document.createElement("a");
                link.href = "#";
                link.innerText = `${name} - ${displayLockLevel}${issueStr}`;

                // Highlight in green if it will be auto-fixed
                if (isFixable) {
                    link.style.color = "limegreen";
                    link.style.fontWeight = "bold";
                }

                link.addEventListener("click", (event) => {
                    event.preventDefault();
                    selectVenue(venue.attributes.id);
                });

                listItem.appendChild(link);
                ulElement.appendChild(listItem);

                // Store reference so we can style it if it's fixed
                listItemsByVenueId[venue.attributes.id] = listItem;
            } catch (innerError) {
                console.error("Error processing venue:", venue, innerError);
            }
        });
    }

    /***************************************************
     * 5. Handle selection changes to highlight fixed venues
     ***************************************************/
    function onSelectionChanged() {
        try {
            // If we had an old selection, check if it's in the failing list
            if (oldSelection && listItemsByVenueId[oldSelection.attributes.id]) {
                // Re-check if the old selection is still failing
                if (!isVenueFailing(oldSelection)) {
                    // It's now fixed, so highlight it green
                    const liElem = listItemsByVenueId[oldSelection.attributes.id];
                    if (liElem) {
                        const link = liElem.querySelector("a");
                        if (link) {
                            link.style.color = "limegreen";
                            link.style.fontWeight = "bold";
                        }
                    }
                }
            }

            // Update oldSelection to the new selection
            const newSel = W.selectionManager.getSelectedDataModelObjects();
            if (newSel && newSel.length === 1 && newSel[0].type === "venue") {
                oldSelection = newSel[0];
            } else {
                oldSelection = null;
            }
        } catch (error) {
            console.error("Error in onSelectionChanged:", error);
        }
    }

    /***************************************************
     * 6. Select a venue by ID
     ***************************************************/
    function selectVenue(venueId) {
        try {
            const venue = W.model.venues.getObjectById(venueId);
            if (venue) {
                // Log the full attributes for troubleshooting
                console.log("DEBUG: Venue attributes:", venue.attributes);

                W.selectionManager.setSelectedModels([venue]);
                console.log("Selected venue:", venue.attributes.name || "No Name");
            } else {
                console.error("Venue not found:", venueId);
            }
        } catch (error) {
            console.error("Error selecting venue:", venueId, error);
        }
    }

    /***************************************************
     * 7. Initialize the script when WME is ready
     ***************************************************/
    if (W?.userscripts?.state.isReady) {
        initializeScript();
    } else {
        document.addEventListener("wme-ready", initializeScript, { once: true });
    }
})();
