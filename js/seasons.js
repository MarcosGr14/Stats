(function defineSeasons(root) {
    "use strict";

    const namespace = root.StatsV2 || {};
    const constants = namespace.constants;
    const data = namespace.data;
    const analytics = namespace.analytics;
    const season = namespace.season;

    if (!constants || !data || !analytics || !season) {
        throw new Error("Stats V2 data, Analytics and Season modules must load before seasons.");
    }

    class SeasonError extends Error {
        constructor(code, message) {
            super(message);
            this.name = "SeasonError";
            this.code = code;
        }
    }

    function cloneState(state) { return JSON.parse(JSON.stringify(state)); }
    function assertState(state) {
        const validation = data.validateState(state);
        if (!validation.valid) throw new SeasonError("INVALID_STATE", validation.errors.join(" "));
    }
    function sortedWeekIds(state, weekIds) {
        const selected = new Set(weekIds);
        return state.weeks.filter((week) => selected.has(week.id))
            .sort((left, right) => left.startDate.localeCompare(right.startDate))
            .map((week) => week.id);
    }
    function nextSeasonNumber(seasons) {
        const used = seasons.map((item) => Number.parseInt(String(item.id).replace(/^season-/, ""), 10))
            .filter(Number.isInteger);
        return (used.length ? Math.max(...used) : 0) + 1;
    }
    function seasonYearFromWeeks(state, weekIds) {
        const years = state.weeks.filter((week) => weekIds.includes(week.id))
            .map((week) => Number(week.startDate.slice(0, 4))).filter(Number.isInteger);
        return years.length ? Math.max(...years) : null;
    }
    function fallbackSeasonYear(timestamp) {
        const date = new Date(timestamp);
        const year = date.getUTCFullYear();
        return date.getUTCMonth() >= 10 ? year + 1 : year;
    }
    function seasonYear(state, record, timestamp) {
        const labelYear = String(record?.label || "").match(/\b(20\d{2})\b/);
        if (labelYear) return Number(labelYear[1]);
        const weekYear = seasonYearFromWeeks(state, record?.weekIds || []);
        return weekYear || fallbackSeasonYear(timestamp);
    }
    function createOpenSeason(number, weekIds, timestamp, year = fallbackSeasonYear(timestamp)) {
        const record = data.createSeason({
            id: `season-${number}`,
            label: `TEMPORADA ${year}`,
            status: "OPEN",
            weekIds,
            startWeekId: weekIds[0] || null
        }, timestamp);
        record.classificationWeekCredits = true;
        return record;
    }

    function ensureCurrentSeason(state, timestamp = new Date().toISOString()) {
        assertState(state);
        const nextState = cloneState(state);
        let changed = false;
        if (!Array.isArray(nextState.seasons)) {
            nextState.seasons = [];
            changed = true;
        }
        if (!Object.prototype.hasOwnProperty.call(nextState.settings, "currentSeasonId")) {
            nextState.settings.currentSeasonId = null;
            changed = true;
        }
        let current = nextState.seasons.find((item) => item.status === "OPEN") || null;
        if (!current) {
            const assigned = new Set(nextState.seasons.flatMap((item) => item.weekIds || []));
            const unassigned = sortedWeekIds(nextState, nextState.weeks.map((week) => week.id).filter((weekId) => !assigned.has(weekId)));
            const previous = [...nextState.seasons].filter((item) => item.status === "CLOSED")
                .sort((left, right) => String(right.closedAt).localeCompare(String(left.closedAt)))[0];
            const year = unassigned.length ? seasonYearFromWeeks(nextState, unassigned)
                : previous ? seasonYear(nextState, previous, timestamp) + 1 : fallbackSeasonYear(timestamp);
            current = createOpenSeason(nextSeasonNumber(nextState.seasons), unassigned, timestamp, year);
            nextState.seasons.push(current);
            changed = true;
        }
        const previous = nextState.seasons.filter((item) => item.status === "CLOSED")
            .sort((left, right) => String(left.closedAt).localeCompare(String(right.closedAt))).at(-1);
        const currentYear = Math.max(seasonYear(nextState, current, timestamp),
            previous ? seasonYear(nextState, previous, timestamp) + 1 : 0);
        if (previous) {
            nextState.participants.forEach((participant) => {
                if (participant.archivedAt && Date.parse(participant.archivedAt) <= Date.parse(current.createdAt)) {
                    participant.archivedAt = null;
                    participant.updatedAt = timestamp;
                    changed = true;
                }
            });
        }
        const currentLabel = `TEMPORADA ${currentYear}`;
        if (current.label !== currentLabel) {
            current.label = currentLabel;
            current.updatedAt = timestamp;
            changed = true;
        }
        const defaultCriteria = Object.fromEntries(constants.CATEGORIES.map(({ id }) => (
            [id, { ...constants.CLASSIFICATION_DEFAULTS }]
        )));
        if (!current.classificationCriteria) {
            current.classificationCriteria = defaultCriteria;
            changed = true;
        } else {
            constants.CATEGORIES.forEach(({ id }) => {
                if (current.classificationCriteria[id]?.minimumEvidenceTypes === undefined) {
                    current.classificationCriteria[id] = {
                        ...(current.classificationCriteria[id] || constants.CLASSIFICATION_DEFAULTS),
                        minimumEvidenceTypes: constants.CLASSIFICATION_DEFAULTS.minimumEvidenceTypes
                    };
                    changed = true;
                }
            });
        }
        // Apply the new qualification threshold once, then honor later edits in Datos.
        if (current.classificationWeekCredits !== true) {
            for (const { id } of constants.CATEGORIES) {
                current.classificationCriteria[id].minimumWeeks = constants.CLASSIFICATION_DEFAULTS.minimumWeeks;
            }
            current.classificationWeekCredits = true;
            changed = true;
        }
        if (!current.categoryClassifications) {
            current.categoryClassifications = {};
            changed = true;
        }
        const assigned = new Set(nextState.seasons.flatMap((item) => item.weekIds || []));
        const missing = sortedWeekIds(nextState, nextState.weeks.map((week) => week.id).filter((weekId) => !assigned.has(weekId)));
        if (missing.length > 0) {
            current.weekIds.push(...missing);
            current.weekIds = sortedWeekIds(nextState, current.weekIds);
            current.startWeekId = current.weekIds[0] || null;
            Object.values(current.categoryClassifications).forEach((record) => {
                if (record.status !== "classified") return;
                const active = record.periods?.at(-1);
                if (active) active.weekIds.push(...missing.filter((id) => !active.weekIds.includes(id)));
            });
            current.updatedAt = timestamp;
            changed = true;
        }
        nextState.seasons.filter((record) => record.status === "CLOSED"
            && record.resultsSnapshot && !Array.isArray(record.resultsSnapshot.categoryStandings))
            .forEach((record) => {
                const historical = season.deriveAllStandings(nextState, {
                    includeOpen: false,
                    weekIds: record.weekIds
                });
                record.resultsSnapshot.categoryStandings = snapshotCategoryStandings(historical);
                record.updatedAt = timestamp;
                changed = true;
            });
        if (nextState.settings.currentSeasonId !== current.id) {
            nextState.settings.currentSeasonId = current.id;
            changed = true;
        }
        assertState(nextState);
        return { state: nextState, season: current, changed };
    }

    function currentSeason(state) {
        const seasonId = state.settings.currentSeasonId;
        return state.seasons.find((item) => item.id === seasonId && item.status === "OPEN")
            || state.seasons.find((item) => item.status === "OPEN") || null;
    }
    function nextSeasonLabel(state, timestamp = new Date().toISOString()) {
        const current = currentSeason(state);
        return `TEMPORADA ${seasonYear(state, current, timestamp) + 1}`;
    }

    function assignWeekToCurrentSeason(state, weekId, timestamp = new Date().toISOString()) {
        const ensured = ensureCurrentSeason(state, timestamp);
        if (!ensured.state.weeks.some((week) => week.id === weekId)) {
            throw new SeasonError("WEEK_NOT_FOUND", "La semana no existe.");
        }
        if (!ensured.season.weekIds.includes(weekId)) {
            throw new SeasonError("ARCHIVED_WEEK", "Esta semana pertenece a una temporada archivada.");
        }
        return ensured.state;
    }

    function periodOptionsForCurrent(state, includeOpen = false) {
        const current = currentSeason(state);
        return { includeOpen, weekIds: current ? [...current.weekIds] : [] };
    }

    function personSnapshot(entry, scoreField) {
        return {
            participantId: entry.participantId,
            name: entry.participant.name,
            imageId: entry.participant.imageId || null,
            catalogPhotoUrl: entry.participant.catalogPhotoUrl || null,
            groupName: entry.group?.name || "Solista",
            score: entry[scoreField]
        };
    }

    function aggregateParticipantMetrics(rows) {
        const totals = new Map();
        rows.forEach((row) => {
            if (!totals.has(row.participantId)) {
                totals.set(row.participantId, {
                    participantId: row.participantId,
                    name: row.participant.name,
                    wins: 0,
                    topThree: 0,
                    standouts: 0
                });
            }
            const total = totals.get(row.participantId);
            total.wins += row.wins;
            total.topThree += row.topThreeAppearances;
            total.standouts += row.standoutVotes;
        });
        return [...totals.values()];
    }

    function metricHighlight(id, label, entries, field, lowerIsBetter = false, requirePositive = false) {
        if (entries.length === 0) return { id, label, value: null, names: [], detail: "Sin datos suficientes" };
        const ordered = [...entries].sort((left, right) => (
            lowerIsBetter ? left[field] - right[field] : right[field] - left[field]
        ) || left.name.localeCompare(right.name, "es", { sensitivity: "base" }));
        const bestValue = ordered[0][field];
        if (requirePositive && bestValue <= 0) {
            return { id, label, value: null, names: [], detail: "Sin datos suficientes" };
        }
        return {
            id,
            label,
            value: bestValue,
            names: ordered.filter((entry) => entry[field] === bestValue).map((entry) => entry.name),
            detail: ""
        };
    }

    function deriveHighlights(state, weekIds, includeOpen = false) {
        const options = { weekIds, includeOpen };
        const derived = analytics.deriveParticipantCategoryMetrics(state, options);
        const totals = aggregateParticipantMetrics(derived.rows);
        const improvedRows = derived.rows.filter((row) => row.evaluatedWeeks >= 3 && row.improvementSlope > 0)
            .map((row) => ({ name: row.participant.name, value: row.improvementSlope }));
        const consistentRows = derived.rows.filter((row) => row.evaluatedWeeks >= 3)
            .map((row) => ({ name: row.participant.name, value: row.standardDeviation }));
        const praised = analytics.deriveMostPraisedSkills(state, options).entries[0] || null;
        return [
            metricHighlight("wins", "Más victorias", totals, "wins", false, true),
            metricHighlight("top-three", "Más Top 3", totals, "topThree", false, true),
            metricHighlight("standouts", "Más destacados", totals, "standouts", false, true),
            metricHighlight("improved", "Mayor mejora", improvedRows, "value"),
            metricHighlight("consistent", "Más consistente", consistentRows, "value", true),
            praised
                ? { id: "praised", label: "Habilidad más elogiada", value: praised.count, names: [praised.tag.name], detail: "" }
                : { id: "praised", label: "Habilidad más elogiada", value: null, names: [], detail: "Sin elogios semanales" }
        ];
    }

    function snapshotCategoryStandings(allStandings) {
        return allStandings.standings.map((standing) => ({
            categoryId: standing.categoryId,
            gender: standing.gender,
            entries: [...standing.eligible, ...standing.provisional].map((entry) => ({
                participantId: entry.participantId,
                name: entry.participant.name,
                imageId: entry.participant.imageId || null,
                catalogPhotoUrl: entry.participant.catalogPhotoUrl || null,
                groupName: entry.group?.name || "Solista",
                seasonScore: entry.seasonScore,
                rank: entry.rank,
                tied: entry.tied,
                eligible: entry.eligible,
                weeksEvaluated: entry.weeksEvaluated,
                wins: entry.wins,
                topThreeAppearances: entry.topThreeAppearances,
                averageWeeklyPoints: entry.averageWeeklyPoints,
                standoutVotes: entry.standoutVotes
            }))
        }));
    }

    function snapshotWeekCategories(state, weekId) {
        const snapshot = Object.fromEntries(state.participants.filter((participant) => participant.categoryIds.length > 0).map((participant) => (
            [participant.id, [...participant.categoryIds]]
        )));
        state.weeklyVotes.filter((vote) => vote.weekId === weekId && vote.categoryId).forEach((vote) => {
            if (!snapshot[vote.participantId]) snapshot[vote.participantId] = [];
            if (!snapshot[vote.participantId].includes(vote.categoryId)) snapshot[vote.participantId].push(vote.categoryId);
        });
        return snapshot;
    }

    function buildResultsSnapshot(state, weekIds) {
        const overview = season.deriveSeasonOverview(state, { includeOpen: false, weekIds });
        const record = currentSeason(state);
        return {
            grandWinners: overview.grandStandings.genders.map((standing) => ({
                gender: standing.gender,
                winners: standing.winners.map((entry) => personSnapshot(entry, "grandScore"))
            })),
            categoryWinners: overview.categoryWinners.map((standing) => ({
                categoryId: standing.categoryId,
                gender: standing.gender,
                winners: standing.winners.map((entry) => personSnapshot(entry, "seasonScore"))
            })),
            categoryStandings: snapshotCategoryStandings(overview.allStandings),
            categoryClassifications: record ? JSON.parse(JSON.stringify(record.categoryClassifications || {})) : {},
            classificationCriteria: record ? JSON.parse(JSON.stringify(record.classificationCriteria || {})) : {},
            highlights: deriveHighlights(state, weekIds, false)
        };
    }

    function closeCurrentSeason(state, timestamp = new Date().toISOString()) {
        let ensured = ensureCurrentSeason(state, timestamp);
        const openWeek = ensured.state.weeks.find((week) => week.status === "OPEN");
        if (openWeek && !constants.VOTER_IDS.every((id) => openWeek.sealedVoterIds?.includes(id))) {
            throw new SeasonError("OPEN_WEEK_EXISTS", "Cierra la semana abierta antes de cerrar la temporada.");
        }
        if (openWeek) {
            ensured = ensureCurrentSeason(namespace.weekly.closeWeek(ensured.state, openWeek.id, timestamp).state, timestamp);
        }
        const current = currentSeason(ensured.state);
        if (!current || current.weekIds.length === 0) {
            throw new SeasonError("EMPTY_SEASON", "La temporada todavía no tiene semanas.");
        }
        const nextState = cloneState(ensured.state);
        const closing = currentSeason(nextState);
        closing.weekIds = sortedWeekIds(nextState, closing.weekIds);
        closing.weekIds.forEach((weekId) => {
            const week = nextState.weeks.find((item) => item.id === weekId);
            if (week && !week.participantCategoryIds) {
                week.participantCategoryIds = snapshotWeekCategories(nextState, weekId);
                week.updatedAt = timestamp;
            }
        });
        closing.startWeekId = closing.weekIds[0];
        closing.endWeekId = closing.weekIds.at(-1);
        closing.resultsSnapshot = buildResultsSnapshot(nextState, closing.weekIds);
        closing.status = "CLOSED";
        closing.closedAt = timestamp;
        closing.updatedAt = timestamp;
        nextState.participants.forEach((participant) => {
            participant.categoryIds = [];
            participant.archivedAt = null;
            participant.updatedAt = timestamp;
        });
        const nextNumber = nextSeasonNumber(nextState.seasons);
        const nextYear = seasonYear(nextState, closing, timestamp) + 1;
        const opened = createOpenSeason(nextNumber, [], timestamp, nextYear);
        nextState.seasons.push(opened);
        nextState.settings.currentSeasonId = opened.id;
        assertState(nextState);
        return { state: nextState, closedSeason: closing, currentSeason: opened };
    }

    namespace.seasons = Object.freeze({
        SeasonError,
        ensureCurrentSeason,
        currentSeason,
        nextSeasonLabel,
        assignWeekToCurrentSeason,
        periodOptionsForCurrent,
        deriveHighlights,
        buildResultsSnapshot,
        closeCurrentSeason
    });
    root.StatsV2 = namespace;
})(globalThis);
