const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
[
    "constants.js", "data.js", "weekly.js", "spotlight.js", "analytics.js", "season.js", "seasons.js"
].forEach((file) => require(path.join(projectRoot, "js", file)));

const { data, weekly, season, seasons } = globalThis.StatsV2;
const stamp = "2026-08-01T12:00:00.000Z";

function fixtureState() {
    const state = data.createEmptyState(stamp);
    state.settings.voters = [{ id: "p1", name: "P1" }, { id: "p2", name: "P2" }];
    state.tags.push(data.createTag({ id: "tag-power", name: "Power", categoryId: "vocal", type: "strength" }, stamp));
    state.participants.push(
        data.createParticipant({ id: "female-one", name: "Ari", gender: "female", categoryIds: ["vocal"] }, stamp),
        data.createParticipant({ id: "male-one", name: "Min", gender: "male", categoryIds: ["vocal"] }, stamp)
    );
    ["2026-08-03T12:00:00.000Z", "2026-08-10T12:00:00.000Z", "2026-08-17T12:00:00.000Z", "2026-08-24T12:00:00.000Z", "2026-08-31T12:00:00.000Z"]
        .forEach((date, index) => {
            const descriptor = weekly.isoWeekForDate(date);
            state.weeks.push(data.createWeek({
                ...descriptor,
                status: "CLOSED",
                closedAt: date
            }, date));
            [["female-one", "standout"], ["male-one", index === 0 ? "good" : "impressed"]]
                .forEach(([participantId, rating]) => {
                    ["p1", "p2"].forEach((userId) => state.weeklyVotes.push(data.createWeeklyVote({
                        id: `vote-${index}-${participantId}-${userId}`,
                        weekId: descriptor.id,
                        participantId,
                        categoryId: "vocal",
                        userId,
                        rating,
                        reasonTagIds: participantId === "female-one" ? ["tag-power"] : []
                    }, date)));
                });
        });
    return state;
}

test("adds one current season without changing existing records", () => {
    const state = fixtureState();
    delete state.seasons;
    delete state.settings.currentSeasonId;
    const preserved = JSON.stringify({
        participants: state.participants,
        groups: state.groups,
        tags: state.tags,
        assignments: state.participantTagAssignments,
        weeks: state.weeks,
        votes: state.weeklyVotes
    });
    const result = seasons.ensureCurrentSeason(state, "2026-09-01T12:00:00.000Z");
    assert.equal(result.changed, true);
    assert.equal(result.season.id, "season-1");
    assert.equal(result.season.status, "OPEN");
    assert.deepEqual(result.season.weekIds, ["2026-W32", "2026-W33", "2026-W34", "2026-W35", "2026-W36"]);
    assert.equal(result.state.settings.currentSeasonId, "season-1");
    assert.equal(result.season.label, "TEMPORADA 2026");
    assert.equal(JSON.stringify({
        participants: result.state.participants,
        groups: result.state.groups,
        tags: result.state.tags,
        assignments: result.state.participantTagAssignments,
        weeks: result.state.weeks,
        votes: result.state.weeklyVotes
    }), preserved);
    assert.equal(data.validateState(result.state).valid, true);
});

test("opens an empty 2027 season during the year-end transition", () => {
    const state = data.createEmptyState("2026-12-05T12:00:00.000Z");
    let result = seasons.ensureCurrentSeason(state, "2026-12-05T12:00:00.000Z");
    assert.equal(result.season.label, "TEMPORADA 2027");
    assert.deepEqual(result.season.weekIds, []);
    const descriptor = weekly.isoWeekForDate("2026-11-30T12:00:00.000Z");
    result.state.weeks.push(data.createWeek({ ...descriptor, status: "OPEN" }, "2026-12-05T12:00:00.000Z"));
    result.state.settings.activeWeekId = descriptor.id;
    result.state = seasons.assignWeekToCurrentSeason(result.state, descriptor.id, "2026-12-05T12:00:00.000Z");
    assert.equal(seasons.currentSeason(result.state).label, "TEMPORADA 2027");
    assert.equal(seasons.nextSeasonLabel(result.state), "TEMPORADA 2028");
    assert.equal(data.validateState(result.state).valid, true);
});

test("backfills complete rankings to older closed-season archive records", () => {
    const state = fixtureState();
    const weekIds = state.weeks.map((week) => week.id);
    const frozenWinners = [{ categoryId: "vocal", gender: "female", winners: [{ participantId: "female-one", name: "Frozen Ari", score: 91 }] }];
    state.seasons = [data.createSeason({
        id: "season-1", label: "TEMPORADA 1", status: "CLOSED", weekIds,
        startWeekId: weekIds[0], endWeekId: weekIds.at(-1), closedAt: stamp,
        resultsSnapshot: { grandWinners: [], categoryWinners: frozenWinners, highlights: [] }
    }, stamp)];

    const result = seasons.ensureCurrentSeason(state, "2026-09-01T12:00:00.000Z");
    const archived = result.state.seasons.find((record) => record.id === "season-1");
    assert.equal(result.changed, true);
    assert.deepEqual(archived.resultsSnapshot.categoryWinners, frozenWinners);
    assert.equal(archived.resultsSnapshot.categoryStandings.length, 12);
    assert.deepEqual(archived.resultsSnapshot.categoryStandings
        .find((standing) => standing.categoryId === "vocal" && standing.gender === "female")
        .entries.map((entry) => entry.name), ["Ari"]);
    assert.equal(data.validateState(result.state).valid, true);
});

test("closes a season with frozen winners and starts the next one", () => {
    let state = seasons.ensureCurrentSeason(fixtureState(), "2026-09-01T12:00:00.000Z").state;
    const weekData = (weeks) => weeks.map(({ participantCategoryIds, updatedAt, ...week }) => week);
    const preserved = JSON.stringify({
        weeks: weekData(state.weeks),
        votes: state.weeklyVotes,
        tags: state.tags
    });
    const result = seasons.closeCurrentSeason(state, "2026-09-07T12:00:00.000Z");
    assert.equal(result.closedSeason.status, "CLOSED");
    assert.equal(result.closedSeason.startWeekId, "2026-W32");
    assert.equal(result.closedSeason.endWeekId, "2026-W36");
    assert.equal(result.closedSeason.resultsSnapshot.grandWinners
        .find((standing) => standing.gender === "female").winners[0].name, "Ari");
    assert.equal(result.closedSeason.resultsSnapshot.categoryWinners
        .find((standing) => standing.categoryId === "vocal" && standing.gender === "male").winners[0].name, "Min");
    assert.equal(result.closedSeason.resultsSnapshot.highlights.length, 6);
    const femaleVocalRanking = result.closedSeason.resultsSnapshot.categoryStandings
        .find((standing) => standing.categoryId === "vocal" && standing.gender === "female");
    assert.deepEqual(femaleVocalRanking.entries.map((entry) => [entry.rank, entry.name, entry.seasonScore]), [
        [1, "Ari", 100]
    ]);
    assert.equal(result.currentSeason.id, "season-2");
    assert.equal(result.currentSeason.status, "OPEN");
    assert.deepEqual(result.currentSeason.weekIds, []);
    assert.deepEqual(result.state.participants.map((participant) => participant.categoryIds), [[], []]);
    assert.deepEqual(result.state.weeks[0].participantCategoryIds["female-one"], ["vocal"]);
    assert.equal(result.state.settings.currentSeasonId, "season-2");
    assert.equal(result.closedSeason.label, "TEMPORADA 2026");
    assert.equal(result.currentSeason.label, "TEMPORADA 2027");
    assert.equal(JSON.stringify({
        weeks: weekData(result.state.weeks),
        votes: result.state.weeklyVotes,
        tags: result.state.tags
    }), preserved);
    assert.deepEqual(result.state.participants.map(({ id, name, groupId, gender, imageId }) => (
        { id, name, groupId, gender, imageId }
    )), state.participants.map(({ id, name, groupId, gender, imageId }) => (
        { id, name, groupId, gender, imageId }
    )));
    const historicStanding = season.deriveCategoryStanding(result.state, {
        categoryId: "vocal", gender: "female", weekIds: result.closedSeason.weekIds
    });
    assert.equal(historicStanding.eligible[0].participant.name, "Ari");
    assert.equal(data.validateState(result.state).valid, true);
});

test("requires a closed week and assigns the next created week to the new season", () => {
    let state = seasons.ensureCurrentSeason(fixtureState(), "2026-09-01T12:00:00.000Z").state;
    state = seasons.closeCurrentSeason(state, "2026-09-07T12:00:00.000Z").state;
    const opened = weekly.openNextIsoWeek(state, "2026-09-08T12:00:00.000Z");
    assert.throws(() => seasons.closeCurrentSeason(opened.state), (error) => (
        error.code === "OPEN_WEEK_EXISTS"
        && error.message === "Cierra la semana abierta antes de cerrar la temporada."
    ));
    state = seasons.assignWeekToCurrentSeason(opened.state, opened.week.id, "2026-09-08T12:00:00.000Z");
    assert.deepEqual(seasons.currentSeason(state).weekIds, ["2026-W37"]);
    assert.equal(data.validateState(state).valid, true);
});

test("does not close an empty season", () => {
    const state = seasons.ensureCurrentSeason(data.createEmptyState(stamp), stamp).state;
    assert.throws(() => seasons.closeCurrentSeason(state), (error) => error.code === "EMPTY_SEASON");
});

test("closes a delivered week with its season and starts week one with restored participants", () => {
    const end = "2026-12-05T12:00:00.000Z";
    let state = seasons.ensureCurrentSeason(fixtureState(), end).state;
    state.participants[0].archivedAt = end;
    const opened = weekly.openCurrentIsoWeek(state, end, end);
    state = seasons.assignWeekToCurrentSeason(opened.state, opened.week.id, end);
    for (const voter of ["p1", "p2"]) state = weekly.sealBallot(state, opened.week.id, voter, end).state;
    const rollover = seasons.closeCurrentSeason(state, end);
    assert.equal(rollover.closedSeason.label, "TEMPORADA 2026");
    assert.equal(rollover.currentSeason.label, "TEMPORADA 2027");
    assert.equal(rollover.state.participants[0].archivedAt, null);
    assert.equal(rollover.state.weeks.find((week) => week.id === opened.week.id).status, "CLOSED");
    const first = weekly.openSeasonWeek(rollover.state, end);
    const next = seasons.assignWeekToCurrentSeason(first.state, first.week.id, end);
    assert.equal(weekly.seasonWeekLabel(next, first.week), "Semana 1 · TEMPORADA 2027");
    assert.throws(() => weekly.reopenWeek(next, opened.week.id), { code: "ARCHIVED_WEEK" });
});

test("repairs archives carried into the new season while preserving later archives", () => {
    const end = "2026-12-05T12:00:00.000Z";
    const { state } = seasons.closeCurrentSeason(fixtureState(), end);
    state.participants[0].archivedAt = "2026-12-04T12:00:00.000Z";
    state.participants[1].archivedAt = "2026-12-06T12:00:00.000Z";
    const repaired = seasons.ensureCurrentSeason(state, "2026-12-07T12:00:00.000Z");
    assert.equal(repaired.state.participants[0].archivedAt, null);
    assert.equal(repaired.state.participants[1].archivedAt, state.participants[1].archivedAt);
    assert.equal(seasons.ensureCurrentSeason(repaired.state).changed, false);
});
