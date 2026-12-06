const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
["constants", "data", "weekly", "spotlight", "profile-history", "analytics", "season", "seasons", "classifications"]
    .forEach((name) => require(path.join(root, "js", `${name}.js`)));
const { constants, data, weekly, seasons, classifications, season } = globalThis.StatsV2;
const timestamp = "2026-04-10T12:00:00.000Z";

function fixture() {
    let state = data.createEmptyState(timestamp);
    state.participants.push(data.createParticipant({ id: "dino", name: "Dino", gender: "male", categoryIds: [] }, timestamp));
    const weeks = [
        ["2026-W11", "2026-03-09", "2026-03-15"],
        ["2026-W12", "2026-03-16", "2026-03-22"],
        ["2026-W13", "2026-03-23", "2026-03-29"],
        ["2026-W14", "2026-03-30", "2026-04-05"]
    ];
    weeks.forEach(([id, startDate, endDate]) => state.weeks.push(data.createWeek({ id, label: id, startDate, endDate, status: "CLOSED", closedAt: timestamp }, timestamp)));
    state = seasons.ensureCurrentSeason(state, timestamp).state;
    state.weeks.slice(0, 3).forEach((week) => constants.VOTER_IDS.forEach((userId, index) => {
        state.weeklyVotes.push(data.createWeeklyVote({ id: `${week.id}-${userId}`, weekId: week.id,
            participantId: "dino", categoryId: "dance", userId,
            rating: index === 0 ? "standout" : "impressed",
            sourceType: week.id === "2026-W11" ? "performance" : "fancam" }, timestamp));
    }));
    return state;
}

test("classification requires enough credits, the average threshold and both reviewers", () => {
    let state = fixture();
    const evidence = classifications.evidenceFor(state, "dino", "dance");
    assert.equal(evidence.weeksEvaluated, 3);
    assert.equal(evidence.weekCredits, 6);
    assert.equal(evidence.averagePoints, 5);
    assert.deepEqual(evidence.evidenceTypes, ["performance", "fancam"]);
    assert.equal(evidence.reviewPeriod, "2026-03-31");
    assert.equal(evidence.ready, true);
    const first = classifications.reviewClassification(state, "dino", "dance", "p1");
    assert.equal(first.completed, false);
    assert.deepEqual(first.state.participants[0].categoryIds, []);
    const second = classifications.reviewClassification(first.state, "dino", "dance", "p2");
    assert.equal(second.completed, true);
    assert.deepEqual(second.state.participants[0].categoryIds, ["dance"]);
    const observationHistory = season.deriveCategoryStanding(second.state, { categoryId: "dance", gender: "male", weekIds: ["2026-W11", "2026-W12", "2026-W13"] });
    assert.equal(observationHistory.eligible.length + observationHistory.provisional.length, 0);
    assert.equal(second.state.weeklyVotes.filter((vote) => vote.participantId === "dino").length, 6);
    const classification = second.state.seasons[0].categoryClassifications[JSON.stringify(["dino", "dance"])];
    assert.deepEqual(classification.confirmedBy, ["p1", "p2"]);
    assert.deepEqual(classification.periods, [{ weekIds: [] }]);
});

test("criteria are editable but bounded per category", () => {
    const state = fixture();
    const updated = classifications.updateCriteria(state, "dance", { minimumWeeks: 7, minimumAveragePoints: 4.5, minimumEvidenceTypes: 3 });
    assert.deepEqual(classifications.criteriaFor(updated, "dance"), { minimumWeeks: 7, minimumAveragePoints: 4.5, minimumEvidenceTypes: 3 });
    assert.equal(classifications.evidenceFor(updated, "dino", "dance").meetsEvidence, false);
    assert.throws(() => classifications.updateCriteria(state, "dance", { minimumWeeks: 0, minimumAveragePoints: 8 }),
        (error) => error.code === "INVALID_CRITERIA");
});

test("pausing stops seasonal scoring and requires fresh evidence to reclassify", () => {
    let state = fixture();
    let first = classifications.reviewClassification(state, "dino", "dance", "p1");
    let classified = classifications.reviewClassification(first.state, "dino", "dance", "p2");
    const pauseState = JSON.parse(JSON.stringify(classified.state));
    pauseState.weeks.push(data.createWeek({ id: "2026-W27", label: "2026-W27", startDate: "2026-06-29",
        endDate: "2026-07-05", status: "CLOSED", closedAt: timestamp }, timestamp));
    const nextQuarter = seasons.ensureCurrentSeason(pauseState, timestamp).state;
    const pause1 = classifications.reviewClassification(nextQuarter, "dino", "dance", "p1", "paused");
    const paused = classifications.reviewClassification(pause1.state, "dino", "dance", "p2", "paused");
    assert.equal(classifications.evidenceFor(paused.state, "dino", "dance").weeksEvaluated, 0);
    assert.equal(paused.state.seasons[0].categoryClassifications[JSON.stringify(["dino", "dance"])].pausedAfterDate, "2026-07-05");
    assert.throws(() => classifications.reviewClassification(paused.state, "dino", "dance", "p1"),
        (error) => error.code === "EVIDENCE_INCOMPLETE");
});

test("shows prenominations and partial evaluations before they count toward classification", () => {
    let state = fixture();
    state.weeklyVotes = [];
    const opened = weekly.openNextIsoWeek(state, timestamp);
    state = seasons.assignWeekToCurrentSeason(opened.state, opened.week.id, timestamp);
    state = weekly.setNomination(state, opened.week.id, "dino", "dance", "p1").state;
    const [nominee] = classifications.categoryCandidates(state, "dance");
    assert.equal(nominee.nominatedWeeks, 1);
    assert.equal(nominee.evidence.weeksEvaluated, 0);
    state.weeklyVotes.push(data.createWeeklyVote({
        id: "open-vote", weekId: opened.week.id, participantId: "dino", categoryId: "vocal",
        userId: "p1", rating: "good"
    }, timestamp));
    const [observing] = classifications.categoryCandidates(state, "vocal");
    assert.equal(observing.weeksWithVotes, 1);
    assert.equal(observing.evidence.weeksEvaluated, 0);
    assert.equal(observing.evidence.ready, false);
});

test("assigns the first week after confirmation to the scoring period", () => {
    const p1 = classifications.reviewClassification(fixture(), "dino", "dance", "p1");
    const p2 = classifications.reviewClassification(p1.state, "dino", "dance", "p2");
    const next = weekly.openNextIsoWeek(p2.state, timestamp);
    const assigned = seasons.assignWeekToCurrentSeason(next.state, next.week.id, timestamp);
    const record = seasons.currentSeason(assigned).categoryClassifications[JSON.stringify(["dino", "dance"])];
    assert.deepEqual(record.periods, [{ weekIds: [next.week.id] }]);
});

test("a solo vote counts once and a shared week counts twice", () => {
    const state = fixture();
    state.weeklyVotes = state.weeklyVotes.filter((vote) => !(vote.weekId === "2026-W13" && vote.userId === "p2"));
    const mixed = classifications.evidenceFor(state, "dino", "dance");
    assert.equal(mixed.weeksEvaluated, 3);
    assert.equal(mixed.sharedWeeks, 2);
    assert.equal(mixed.weekCredits, 5);
    assert.equal(mixed.averagePoints, 16 / 3);
    assert.equal(mixed.ready, true);

    state.weeklyVotes = state.weeklyVotes.filter((vote) => vote.userId === "p1");
    const solo = classifications.evidenceFor(state, "dino", "dance");
    assert.equal(solo.weekCredits, 3);
    assert.equal(solo.averagePoints, 6);
    assert.equal(solo.ready, false);
});

test("updates existing active season thresholds to five once", () => {
    const state = fixture();
    delete state.seasons[0].classificationWeekCredits;
    state.seasons[0].classificationCriteria.dance.minimumWeeks = 3;
    const migrated = seasons.ensureCurrentSeason(state, timestamp);
    assert.equal(migrated.season.classificationCriteria.dance.minimumWeeks, 5);

    const customized = classifications.updateCriteria(migrated.state, "dance", {
        minimumWeeks: 6, minimumAveragePoints: 4.2, minimumEvidenceTypes: 2
    }, timestamp);
    assert.equal(seasons.ensureCurrentSeason(customized, timestamp).season.classificationCriteria.dance.minimumWeeks, 6);
});
