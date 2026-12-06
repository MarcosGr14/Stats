(function defineWeeklyVoting(root) {
    "use strict";

    const namespace = root.StatsV2 || {};
    const constants = namespace.constants;
    const data = namespace.data;

    if (!constants || !data) throw new Error("Stats V2 constants and data must load before weekly voting.");

    const DAY_MS = 24 * 60 * 60 * 1000;
    const PANAMA_TIME_ZONE = "America/Panama";
    const ratingById = new Map(constants.RATING_OPTIONS.map((rating) => [rating.id, rating]));
    const categoryIds = new Set(constants.CATEGORIES.map((category) => category.id));

    class WeeklyError extends Error {
        constructor(code, message) {
            super(message);
            this.name = "WeeklyError";
            this.code = code;
        }
    }

    function cloneState(state) { return JSON.parse(JSON.stringify(state)); }
    function assertState(state) {
        const validation = data.validateState(state);
        if (!validation.valid) throw new WeeklyError("INVALID_STATE", validation.errors.join(" "));
    }
    function datePartsInPanama(value) {
        const date = value instanceof Date ? value : new Date(value);
        if (Number.isNaN(date.getTime())) throw new WeeklyError("INVALID_DATE", "La fecha no es válida.");
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: PANAMA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"
        }).formatToParts(date);
        const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
        return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
    }
    function dateKey(date) {
        return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
    }
    function isoWeekForDate(value = new Date()) {
        const parts = datePartsInPanama(value);
        const localDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
        const weekday = (localDate.getUTCDay() + 6) % 7;
        const monday = new Date(localDate.getTime() - weekday * DAY_MS);
        const thursday = new Date(monday.getTime() + 3 * DAY_MS);
        const isoYear = thursday.getUTCFullYear();
        const januaryFourth = new Date(Date.UTC(isoYear, 0, 4));
        const januaryFourthWeekday = (januaryFourth.getUTCDay() + 6) % 7;
        const firstMonday = new Date(januaryFourth.getTime() - januaryFourthWeekday * DAY_MS);
        const weekNumber = Math.floor((monday.getTime() - firstMonday.getTime()) / (7 * DAY_MS)) + 1;
        const sunday = new Date(monday.getTime() + 6 * DAY_MS);
        const paddedWeek = String(weekNumber).padStart(2, "0");
        return {
            id: `${isoYear}-W${paddedWeek}`, label: `W${paddedWeek}`,
            startDate: dateKey(monday), endDate: dateKey(sunday), timeZone: PANAMA_TIME_ZONE
        };
    }
    function formatWeekRange(week, locale = "es-PA") {
        const format = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
        const start = new Date(`${week.startDate}T12:00:00.000Z`);
        const end = new Date(`${week.endDate}T12:00:00.000Z`);
        return `${format.format(start)} - ${format.format(end)}`;
    }
    function findWeek(state, weekId) {
        const week = state.weeks.find((item) => item.id === weekId);
        if (!week) throw new WeeklyError("WEEK_NOT_FOUND", "La semana seleccionada no existe.");
        return week;
    }
    function findParticipant(state, participantId) {
        const participant = state.participants.find((item) => item.id === participantId);
        if (!participant) throw new WeeklyError("PARTICIPANT_NOT_FOUND", "El participante no existe.");
        return participant;
    }
    function assertVoter(state, userId) {
        if (!constants.VOTER_IDS.includes(userId) || !state.settings.voters.some((voter) => voter.id === userId)) {
            throw new WeeklyError("INVALID_VOTER", "El votante debe ser P1 o P2.");
        }
    }
    function assertParticipantCategory(state, weekId, participant, categoryId) {
        if (!categoryIds.has(categoryId)) throw new WeeklyError("INVALID_CATEGORY", "Selecciona una categoría válida.");
        // Weekly evaluation is open to discovery; classification is a separate season process.
    }

    function seasonWeekLabel(state, week) {
        const season = state.seasons?.find((item) => item.weekIds.includes(week.id));
        return season ? `Semana ${season.weekIds.indexOf(week.id) + 1} · ${season.label}` : week.label;
    }

    function openSeasonWeek(state, timestamp = new Date().toISOString()) {
        const current = state.seasons?.find((item) => item.status === "OPEN");
        if (!current || current.weekIds.length) return openNextIsoWeek(state, timestamp);
        const today = isoWeekForDate(timestamp);
        const latest = [...state.weeks].sort((left, right) => left.startDate.localeCompare(right.startDate)).at(-1);
        if (latest && latest.startDate >= today.startDate) return openNextIsoWeek(state, timestamp);
        return openCurrentIsoWeek(state, timestamp, timestamp);
    }

    function openCurrentIsoWeek(state, value = new Date(), timestamp = new Date().toISOString()) {
        assertState(state);
        const descriptor = isoWeekForDate(value);
        const existing = state.weeks.find((week) => week.id === descriptor.id);
        if (existing) {
            if (existing.status === "CLOSED") {
                throw new WeeklyError("WEEK_CLOSED", `${descriptor.label} está cerrada. Reábrela para editar.`);
            }
            const nextState = cloneState(state);
            nextState.settings.activeWeekId = existing.id;
            assertState(nextState);
            return { state: nextState, week: nextState.weeks.find((week) => week.id === existing.id), created: false };
        }
        const openWeek = state.weeks.find((week) => week.status === "OPEN");
        if (openWeek) throw new WeeklyError("OPEN_WEEK_EXISTS", `Cierra ${openWeek.label} antes de abrir ${descriptor.label}.`);
        const nextState = cloneState(state);
        const week = data.createWeek({ ...descriptor, id: descriptor.id, status: "OPEN" }, timestamp);
        nextState.weeks.push(week);
        nextState.settings.activeWeekId = week.id;
        assertState(nextState);
        return { state: nextState, week, created: true };
    }
    function openNextIsoWeek(state, timestamp = new Date().toISOString()) {
        assertState(state);
        const openWeek = state.weeks.find((week) => week.status === "OPEN");
        if (openWeek) {
            throw new WeeklyError("OPEN_WEEK_EXISTS", "Cierra la semana abierta antes de crear una nueva.");
        }
        if (state.weeks.length === 0) {
            throw new WeeklyError("WEEK_NOT_FOUND", "Abre la semana actual antes de crear una nueva.");
        }
        const latestWeek = [...state.weeks].sort((left, right) => left.startDate.localeCompare(right.startDate)).at(-1);
        const nextMonday = new Date(`${latestWeek.startDate}T12:00:00.000Z`);
        nextMonday.setUTCDate(nextMonday.getUTCDate() + 7);
        const descriptor = isoWeekForDate(nextMonday);
        if (state.weeks.some((week) => week.id === descriptor.id)) {
            throw new WeeklyError("WEEK_EXISTS", `${descriptor.label} ya está registrada.`);
        }
        const nextState = cloneState(state);
        const week = data.createWeek({ ...descriptor, id: descriptor.id, status: "OPEN" }, timestamp);
        nextState.weeks.push(week);
        nextState.settings.activeWeekId = week.id;
        assertState(nextState);
        return { state: nextState, week, created: true };
    }
    function closeWeek(state, weekId, timestamp = new Date().toISOString()) {
        assertState(state);
        const current = findWeek(state, weekId);
        if (current.status === "CLOSED") throw new WeeklyError("WEEK_CLOSED", "La semana ya está cerrada.");
        if (!constants.VOTER_IDS.every((id) => current.sealedVoterIds?.includes(id))) {
            throw new WeeklyError("BALLOTS_PENDING", "P1 y P2 deben entregar sus evaluaciones antes de cerrar la semana.");
        }
        const nextState = cloneState(state);
        const week = nextState.weeks.find((item) => item.id === weekId);
        const participantCategoryIds = Object.fromEntries(nextState.participants
            .filter((participant) => participant.categoryIds.length > 0).map((participant) => (
                [participant.id, [...participant.categoryIds]]
            )));
        nextState.weeklyVotes.filter((vote) => vote.weekId === weekId && vote.categoryId)
            .forEach((vote) => {
                if (!participantCategoryIds[vote.participantId]) participantCategoryIds[vote.participantId] = [];
                if (!participantCategoryIds[vote.participantId].includes(vote.categoryId)) {
                    participantCategoryIds[vote.participantId].push(vote.categoryId);
                }
            });
        week.participantCategoryIds = participantCategoryIds;
        week.status = "CLOSED";
        if (Object.prototype.hasOwnProperty.call(week, "closed")) week.closed = true;
        week.closedAt = timestamp;
        week.updatedAt = timestamp;
        if (nextState.settings.activeWeekId === weekId) nextState.settings.activeWeekId = null;
        assertState(nextState);
        return { state: nextState, week };
    }
    function reopenWeek(state, weekId, timestamp = new Date().toISOString()) {
        assertState(state);
        const current = findWeek(state, weekId);
        if (state.seasons?.some((season) => season.status === "CLOSED" && season.weekIds.includes(weekId))) {
            throw new WeeklyError("ARCHIVED_WEEK", "Las semanas de una temporada archivada son de consulta.");
        }
        if (current.status !== "CLOSED") throw new WeeklyError("WEEK_OPEN", "Solo puedes reabrir una semana cerrada.");
        const otherOpenWeek = state.weeks.find((week) => week.status === "OPEN" && week.id !== weekId);
        if (otherOpenWeek) {
            throw new WeeklyError("OPEN_WEEK_EXISTS", "Cierra la semana abierta antes de reabrir otra.");
        }
        const nextState = cloneState(state);
        const week = nextState.weeks.find((item) => item.id === weekId);
        week.status = "OPEN";
        week.sealedVoterIds = [];
        if (Object.prototype.hasOwnProperty.call(week, "closed")) week.closed = false;
        week.reopenedAt = timestamp;
        week.reopenCount = (week.reopenCount || 0) + 1;
        week.updatedAt = timestamp;
        nextState.settings.activeWeekId = weekId;
        assertState(nextState);
        return { state: nextState, week };
    }

    function findVote(state, weekId, participantId, categoryId, userId) {
        return state.weeklyVotes.find((vote) => vote.weekId === weekId
            && vote.participantId === participantId && vote.categoryId === categoryId
            && vote.userId === userId && vote.legacyUncategorized !== true) || null;
    }
    function findLegacyVote(state, weekId, participantId, userId) {
        return state.weeklyVotes.find((vote) => vote.weekId === weekId
            && vote.participantId === participantId && vote.userId === userId
            && vote.legacyUncategorized === true) || null;
    }
    function normalizeVoteInput(state, input) {
        const week = findWeek(state, input.weekId);
        if (week.status !== "OPEN") throw new WeeklyError("WEEK_CLOSED", "La semana está cerrada.");
        if (week.sealedVoterIds?.includes(input.userId)) throw new WeeklyError("BALLOT_SEALED", "Esta evaluación ya se entregó y quedó bloqueada.");
        const participant = findParticipant(state, input.participantId);
        if (participant.archivedAt !== null) {
            throw new WeeklyError("PARTICIPANT_ARCHIVED", "Los participantes archivados no reciben votos nuevos.");
        }
        assertParticipantCategory(state, week.id, participant, input.categoryId);
        assertVoter(state, input.userId);
        if (!ratingById.has(input.rating)) throw new WeeklyError("INVALID_RATING", "Selecciona una valoración válida.");
        const reasonTagIds = Array.isArray(input.reasonTagIds) ? [...new Set(input.reasonTagIds)] : [];
        if (reasonTagIds.some((tagId) => typeof tagId !== "string")) {
            throw new WeeklyError("INVALID_REASONS", "Los motivos deben usar tags válidos.");
        }
        if (reasonTagIds.length > constants.MAX_WEEKLY_REASON_TAGS) {
            throw new WeeklyError("REASON_LIMIT", `Elige hasta ${constants.MAX_WEEKLY_REASON_TAGS} motivos.`);
        }
        const tagIds = new Set(state.tags.map((tag) => tag.id));
        if (reasonTagIds.some((tagId) => !tagIds.has(tagId))) {
            throw new WeeklyError("TAG_NOT_FOUND", "Uno o más tags de motivo ya no existen.");
        }
        const note = typeof input.note === "string" ? input.note.trim() : "";
        if (note.length > constants.MAX_WEEKLY_NOTE_LENGTH) {
            throw new WeeklyError("NOTE_TOO_LONG", `La nota admite hasta ${constants.MAX_WEEKLY_NOTE_LENGTH} caracteres.`);
        }
        const sourceType = typeof input.sourceType === "string" ? input.sourceType : "";
        if (sourceType && !constants.EVIDENCE_TYPES.some((item) => item.id === sourceType)) {
            throw new WeeklyError("INVALID_SOURCE_TYPE", "Selecciona un tipo de evidencia válido.");
        }
        const sourceUrl = typeof input.sourceUrl === "string" ? input.sourceUrl.trim() : "";
        if (sourceUrl) {
            if (sourceUrl.length > constants.MAX_WEEKLY_SOURCE_URL_LENGTH) {
                throw new WeeklyError("SOURCE_URL_TOO_LONG", `El enlace admite hasta ${constants.MAX_WEEKLY_SOURCE_URL_LENGTH} caracteres.`);
            }
            let parsed;
            try { parsed = new URL(sourceUrl); } catch (_) {
                throw new WeeklyError("INVALID_SOURCE_URL", "Escribe un enlace válido con https:// o http://.");
            }
            if (!["https:", "http:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
                throw new WeeklyError("INVALID_SOURCE_URL", "El enlace debe usar https:// o http:// y no incluir credenciales.");
            }
        }
        return { reasonTagIds, note, sourceType, sourceUrl };
    }
    function standoutCountForUser(state, weekId, userId, ignoredVoteId = null) {
        return state.weeklyVotes.filter((vote) => vote.weekId === weekId && vote.userId === userId
            && vote.rating === "standout" && vote.id !== ignoredVoteId).length;
    }
    function upsertVote(state, input, timestamp = new Date().toISOString()) {
        assertState(state);
        const normalized = normalizeVoteInput(state, input);
        const existing = findVote(state, input.weekId, input.participantId, input.categoryId, input.userId);
        if (input.rating === "standout"
            && standoutCountForUser(state, input.weekId, input.userId, existing && existing.id) >= constants.MAX_WEEKLY_STANDOUTS) {
            throw new WeeklyError("STANDOUT_LIMIT",
                `Ya usaste los ${constants.MAX_WEEKLY_STANDOUTS} destacados de esta semana. Cambia o elimina otro primero.`);
        }
        const nextState = cloneState(state);
        let vote;
        if (existing) {
            vote = nextState.weeklyVotes.find((item) => item.id === existing.id);
            Object.assign(vote, {
                rating: input.rating, reasonTagIds: normalized.reasonTagIds,
                note: normalized.note, sourceType: normalized.sourceType, sourceUrl: normalized.sourceUrl,
                updatedAt: timestamp
            });
            if (Object.prototype.hasOwnProperty.call(vote, "selectedTagIds")) {
                vote.selectedTagIds = [...normalized.reasonTagIds];
            }
        } else {
            vote = data.createWeeklyVote({
                weekId: input.weekId, participantId: input.participantId, categoryId: input.categoryId,
                userId: input.userId, rating: input.rating,
                reasonTagIds: normalized.reasonTagIds, note: normalized.note,
                sourceType: normalized.sourceType, sourceUrl: normalized.sourceUrl
            }, timestamp);
            nextState.weeklyVotes.push(vote);
        }
        assertState(nextState);
        return { state: nextState, vote, created: !existing };
    }
    function removeVote(state, weekId, participantId, categoryId, userId) {
        assertState(state);
        const week = findWeek(state, weekId);
        if (week.status !== "OPEN") throw new WeeklyError("WEEK_CLOSED", "La semana está cerrada.");
        if (week.sealedVoterIds?.includes(userId)) throw new WeeklyError("BALLOT_SEALED", "Esta evaluación ya se entregó y quedó bloqueada.");
        const participant = findParticipant(state, participantId);
        assertParticipantCategory(state, week.id, participant, categoryId);
        assertVoter(state, userId);
        const existing = findVote(state, weekId, participantId, categoryId, userId);
        if (!existing) return { state: cloneState(state), vote: null, removed: false };
        const nextState = cloneState(state);
        nextState.weeklyVotes = nextState.weeklyVotes.filter((vote) => vote.id !== existing.id);
        assertState(nextState);
        return { state: nextState, vote: { ...existing }, removed: true };
    }

    function sealBallot(state, weekId, userId, timestamp = new Date().toISOString()) {
        assertState(state);
        const week = findWeek(state, weekId);
        if (week.status !== "OPEN") throw new WeeklyError("WEEK_CLOSED", "La semana no está abierta.");
        assertVoter(state, userId);
        if (week.sealedVoterIds?.includes(userId)) throw new WeeklyError("BALLOT_ALREADY_SEALED", "Esta evaluación ya fue entregada.");
        const next = cloneState(state);
        const target = next.weeks.find((item) => item.id === weekId);
        target.sealedVoterIds = [...(target.sealedVoterIds || []), userId];
        target.updatedAt = timestamp;
        assertState(next);
        return { state: next, sealedVoterIds: target.sealedVoterIds };
    }
    function assignLegacyVoteCategory(state, voteId, categoryId, timestamp = new Date().toISOString()) {
        assertState(state);
        const existing = state.weeklyVotes.find((vote) => vote.id === voteId);
        if (!existing || existing.legacyUncategorized !== true) {
            throw new WeeklyError("LEGACY_VOTE_NOT_FOUND", "El voto anterior sin categoría ya no existe.");
        }
        const week = findWeek(state, existing.weekId);
        if (week.status !== "OPEN") throw new WeeklyError("WEEK_CLOSED", "Reabre la semana antes de categorizar este voto anterior.");
        if (week.sealedVoterIds?.includes(existing.userId)) throw new WeeklyError("BALLOT_SEALED", "Esta evaluación ya se entregó y quedó bloqueada.");
        const participant = findParticipant(state, existing.participantId);
        assertParticipantCategory(state, week.id, participant, categoryId);
        if (findVote(state, existing.weekId, existing.participantId, categoryId, existing.userId)) {
            throw new WeeklyError("CATEGORY_VOTE_EXISTS", "Esta categoría ya tiene un voto del mismo usuario en la semana.");
        }
        const nextState = cloneState(state);
        const vote = nextState.weeklyVotes.find((item) => item.id === voteId);
        vote.categoryId = categoryId;
        delete vote.legacyUncategorized;
        vote.updatedAt = timestamp;
        assertState(nextState);
        return { state: nextState, vote };
    }

    function ratingScore(ratingId) { return ratingById.get(ratingId)?.score ?? null; }
    function deriveMetricsFromVotes(votes, identifiers = {}) {
        const scores = votes.map((vote) => ratingScore(vote.rating));
        return {
            participantId: identifiers.participantId || votes[0]?.participantId || null,
            categoryId: identifiers.categoryId || votes[0]?.categoryId || null,
            weekId: identifiers.weekId || votes[0]?.weekId || null,
            weeklyPoints: scores.reduce((total, score) => total + score, 0),
            votesCount: votes.length,
            votersCount: new Set(votes.map((vote) => vote.userId)).size,
            standoutCount: votes.filter((vote) => vote.rating === "standout").length,
            ratingDifference: scores.length === constants.VOTER_IDS.length ? Math.max(...scores) - Math.min(...scores) : null,
            provisional: votes.length === 1
        };
    }
    function deriveCategoryWeeklyMetrics(state, weekId, participantId, categoryId) {
        findWeek(state, weekId);
        const participant = findParticipant(state, participantId);
        assertParticipantCategory(state, weekId, participant, categoryId);
        const votes = state.weeklyVotes.filter((vote) => vote.weekId === weekId
            && vote.participantId === participantId && vote.categoryId === categoryId
            && vote.legacyUncategorized !== true);
        return deriveMetricsFromVotes(votes, { participantId, categoryId, weekId });
    }
    function compareWeeklyMetrics(left, right, priority = "voters") {
        const secondary = priority === "standouts" ? "standoutCount" : "votersCount";
        const tertiary = secondary === "votersCount" ? "standoutCount" : "votersCount";
        return right.weeklyPoints - left.weeklyPoints
            || right[secondary] - left[secondary]
            || right[tertiary] - left[tertiary];
    }
    function sameRankMetrics(left, right) {
        return left.weeklyPoints === right.weeklyPoints
            && left.votersCount === right.votersCount
            && left.standoutCount === right.standoutCount;
    }
    function deriveWeeklyRanking(state, weekId, categoryId) {
        findWeek(state, weekId);
        if (!categoryIds.has(categoryId)) throw new WeeklyError("INVALID_CATEGORY", "Selecciona una categoría válida para el ranking.");
        const participantsById = new Map(state.participants.map((participant) => [participant.id, participant]));
        const votesByParticipant = new Map();
        state.weeklyVotes
            .filter((vote) => vote.weekId === weekId && vote.categoryId === categoryId && vote.legacyUncategorized !== true)
            .forEach((vote) => {
                if (!votesByParticipant.has(vote.participantId)) votesByParticipant.set(vote.participantId, []);
                votesByParticipant.get(vote.participantId).push(vote);
            });
        const items = [...votesByParticipant].map(([participantId, votes]) => ({
            participant: participantsById.get(participantId),
            metrics: deriveMetricsFromVotes(votes, { participantId, categoryId, weekId }),
            rank: null, tied: false
        })).filter((item) => item.participant);
        items.sort((left, right) => compareWeeklyMetrics(left.metrics, right.metrics, state.settings.weeklyTieBreakPriority)
            || left.participant.name.localeCompare(right.participant.name, "es", { sensitivity: "base" }));
        items.forEach((item, index) => {
            item.rank = index > 0 && sameRankMetrics(item.metrics, items[index - 1].metrics)
                ? items[index - 1].rank : index + 1;
        });
        items.forEach((item, index) => {
            item.tied = (index > 0 && sameRankMetrics(item.metrics, items[index - 1].metrics))
                || (index < items.length - 1 && sameRankMetrics(item.metrics, items[index + 1].metrics));
        });
        return items;
    }
    function createWeeklyPointsProvider(state, weekId) {
        findWeek(state, weekId);
        return (participant, categoryId) => {
            if (!categoryId || !categoryIds.has(categoryId)) return null;
            const metrics = deriveCategoryWeeklyMetrics(state, weekId, participant.id, categoryId);
            return metrics.votesCount > 0 ? metrics.weeklyPoints : null;
        };
    }
    function weeklyProgress(state, weekId, userId) {
        findWeek(state, weekId);
        assertVoter(state, userId);
        const votes = state.weeklyVotes.filter((vote) => vote.weekId === weekId && vote.userId === userId);
        const standoutsUsed = votes.filter((vote) => vote.rating === "standout").length;
        return {
            evaluatedCount: votes.length,
            standoutsUsed,
            standoutsRemaining: constants.MAX_WEEKLY_STANDOUTS - standoutsUsed,
            standoutLimitReached: standoutsUsed >= constants.MAX_WEEKLY_STANDOUTS
        };
    }
    function updateTieBreakPriority(state, priority, timestamp = new Date().toISOString()) {
        assertState(state);
        if (!["voters", "standouts"].includes(priority)) throw new WeeklyError("INVALID_TIEBREAK", "Selecciona una regla de desempate válida.");
        const next = cloneState(state);
        next.settings.weeklyTieBreakPriority = priority;
        next.meta.updatedAt = timestamp;
        assertState(next);
        return next;
    }
    function comparableText(value) { return String(value || "").trim().toLocaleLowerCase("es"); }
    function categoriesForParticipant(state, weekId, participantId) {
        const week = findWeek(state, weekId);
        const participant = findParticipant(state, participantId);
        const recorded = state.weeklyVotes
            .filter((vote) => vote.weekId === weekId && vote.participantId === participantId && vote.categoryId)
            .map((vote) => vote.categoryId);
        const archived = week.participantCategoryIds?.[participantId] || recorded;
        return [...new Set(week.status === "CLOSED" ? archived : constants.CATEGORIES.map((category) => category.id))]
            .filter((categoryId) => categoryIds.has(categoryId));
    }
    function nominationFor(state, weekId, participantId, categoryId) {
        const week = findWeek(state, weekId);
        return (week.nominations || []).find((item) => item.participantId === participantId && item.categoryId === categoryId) || null;
    }
    function setNomination(state, weekId, participantId, categoryId, userId, nominated = true, timestamp = new Date().toISOString()) {
        assertState(state);
        const week = findWeek(state, weekId);
        if (week.status !== "OPEN") throw new WeeklyError("WEEK_CLOSED", "La semana está cerrada.");
        const participant = findParticipant(state, participantId);
        if (participant.archivedAt !== null) throw new WeeklyError("PARTICIPANT_ARCHIVED", "Restaura al participante para nominarlo.");
        assertVoter(state, userId);
        if (!categoryIds.has(categoryId)) throw new WeeklyError("INVALID_CATEGORY", "Selecciona una categoría para nominar.");
        const next = cloneState(state);
        const targetWeek = findWeek(next, weekId);
        if (!Array.isArray(targetWeek.nominations)) targetWeek.nominations = [];
        let item = targetWeek.nominations.find((entry) => entry.participantId === participantId && entry.categoryId === categoryId);
        if (nominated) {
            if (!item) {
                item = { participantId, categoryId, voterIds: [] };
                targetWeek.nominations.push(item);
            }
            if (!item.voterIds.includes(userId)) item.voterIds.push(userId);
        } else if (item) {
            item.voterIds = item.voterIds.filter((id) => id !== userId);
            if (!item.voterIds.length) targetWeek.nominations = targetWeek.nominations.filter((entry) => entry !== item);
        }
        targetWeek.updatedAt = timestamp;
        assertState(next);
        return { state: next, nomination: nominationFor(next, weekId, participantId, categoryId), nominated };
    }
    function filterWeeklyParticipants(state, weekId, userId, options = {}) {
        const week = findWeek(state, weekId);
        assertVoter(state, userId);
        const query = comparableText(options.query);
        const categoryId = options.categoryId || "all";
        const gender = options.gender || "all";
        const groupId = options.groupId || "all";
        const evaluation = options.evaluation || "all";
        const nomineesOnly = options.nomineesOnly === true;
        const groupsById = new Map(state.groups.map((group) => [group.id, group.name]));
        const historicalIds = new Set(state.weeklyVotes.filter((vote) => vote.weekId === weekId).map((vote) => vote.participantId));
        const nominatedIds = new Set((week.nominations || []).filter((item) => (
            categoryId === "all" || item.categoryId === categoryId
        )).map((item) => item.participantId));
        return state.participants
            .filter((participant) => participant.archivedAt === null || (week.status === "CLOSED" && historicalIds.has(participant.id)))
            .filter((participant) => !nomineesOnly || nominatedIds.has(participant.id))
            .filter((participant) => categoryId === "all" || categoriesForParticipant(state, weekId, participant.id).includes(categoryId))
            .filter((participant) => gender === "all" || participant.gender === gender)
            .filter((participant) => groupId === "all" || (groupId === "soloist" ? participant.groupId === null : participant.groupId === groupId))
            .filter((participant) => {
                const groupName = participant.groupId ? groupsById.get(participant.groupId) : "";
                return !query || comparableText(participant.name).includes(query) || comparableText(groupName).includes(query);
            })
            .filter((participant) => {
                const votes = state.weeklyVotes.filter((vote) => vote.weekId === weekId
                    && vote.participantId === participant.id && vote.userId === userId
                    && (categoryId === "all" || vote.categoryId === categoryId));
                if (evaluation === "all") return true;
                if (evaluation === "evaluated") return votes.length > 0;
                if (evaluation === "not-evaluated") return votes.length === 0;
                return votes.some((vote) => vote.rating === evaluation);
            })
            .sort((left, right) => left.name.localeCompare(right.name, "es", { sensitivity: "base" }));
    }

    namespace.weekly = Object.freeze({
        WeeklyError, PANAMA_TIME_ZONE, isoWeekForDate, formatWeekRange,
        seasonWeekLabel, openSeasonWeek, openCurrentIsoWeek, openNextIsoWeek, closeWeek, reopenWeek,
        findVote, findLegacyVote, upsertVote, removeVote, sealBallot, assignLegacyVoteCategory,
        ratingScore, standoutCountForUser, deriveMetricsFromVotes, deriveCategoryWeeklyMetrics,
        compareWeeklyMetrics, sameRankMetrics, deriveWeeklyRanking, updateTieBreakPriority, createWeeklyPointsProvider,
        weeklyProgress, categoriesForParticipant, nominationFor, setNomination, filterWeeklyParticipants
    });
    root.StatsV2 = namespace;
})(globalThis);
