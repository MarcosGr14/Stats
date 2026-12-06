(function defineSeasonView(root) {
    "use strict";

    const namespace = root.StatsV2 || {};
    const constants = namespace.constants;
    const season = namespace.season;
    const seasons = namespace.seasons;
    const classifications = namespace.classifications;
    const ui = namespace.ui;

    if (!constants || !season || !seasons || !classifications || !ui) {
        throw new Error("Stats V2 constants, UI helpers and Season Standings must load before the Season view.");
    }

    const { element, initials, categoryLabel, genderLabel, decimal } = ui;

    function createViewModel(state, options = {}) {
        const periodOptions = seasons.periodOptionsForCurrent(state, options.includeOpen === true);
        const overview = season.deriveSeasonOverview(state, periodOptions);
        const categoryId = options.categoryId || "vocal";
        const gender = options.gender || "female";
        return Object.freeze({
            overview,
            standing: season.findStanding(overview.allStandings, categoryId, gender),
            categoryId,
            gender
        });
    }

    function createController(options) {
        const getState = options.getState;
        const commitState = options.commitState;
        const canWrite = options.canWrite || (() => true);
        const notify = options.notify || (() => {});
        const viewParticipant = options.viewParticipant;
        const getImage = options.getImage || null;
        let activeView = "season";
        let includeOpen = false;
        let categoryId = "vocal";
        let gender = "female";
        let classificationGender = "all";
        let currentModel = null;
        let renderGeneration = 0;
        let imageUrls = [];
        let imagePromises = new Map();
        const byId = (id) => document.getElementById(id);
        const elements = {
            seasonView: byId("season"),
            rankingsView: byId("rankings"),
            classificationView: byId("classification-view"),
            classificationSeasonLabel: byId("classification-season-label"),
            classificationPeriodLabel: byId("classification-period-label"),
            seasonMode: byId("season-mode"),
            seasonPeriod: byId("season-period"),
            seasonLiveStatus: byId("season-live-status"),
            seasonIncludeOpen: byId("season-include-open"),
            rankingsMode: byId("rankings-mode"),
            rankingsPeriod: byId("rankings-period"),
            rankingsLiveStatus: byId("rankings-live-status"),
            rankingsIncludeOpen: byId("rankings-include-open"),
            categoryTabs: [...document.querySelectorAll("[data-season-category]")],
            genderButtons: [...document.querySelectorAll("[data-season-gender]")],
            classificationCategoryTabs: [...document.querySelectorAll("[data-classification-category]")],
            classificationGenderButtons: [...document.querySelectorAll("[data-classification-gender]")],
            grandGrid: byId("season-grand-grid"),
            categoryWinners: byId("season-category-winners"),
            standingKicker: byId("season-standing-kicker"),
            standingCount: byId("season-standing-count"),
            podium: byId("season-podium"),
            eligibleBody: byId("season-eligible-body"),
            eligibleEmpty: byId("season-eligible-empty"),
            provisionalList: byId("season-provisional-list"),
            seasonRenderTime: byId("season-render-time"),
            rankingsRenderTime: byId("rankings-render-time"),
            classificationList: byId("classification-candidate-list"),
            classificationEmpty: byId("classification-candidate-empty"),
            classificationSummary: byId("classification-review-summary"),
            classificationCriteriaForm: byId("classification-criteria-form"),
            classificationCriteriaFields: byId("classification-criteria-fields"),
            classificationCriteriaStatus: byId("classification-criteria-status"),
            weeklyTiebreakForm: byId("weekly-tiebreak-form"),
            dialog: byId("season-breakdown-dialog"),
            breakdownContent: byId("season-breakdown-content")
        };

        function revokeImages() {
            imageUrls.forEach((url) => URL.revokeObjectURL(url));
            imageUrls = [];
            imagePromises = new Map();
        }

        function imageUrl(imageId) {
            if (!getImage || !imageId) return Promise.resolve(null);
            if (!imagePromises.has(imageId)) {
                imagePromises.set(imageId, Promise.resolve(getImage(imageId)).then((record) => {
                    if (!record?.blob) return null;
                    const url = URL.createObjectURL(record.blob);
                    imageUrls.push(url);
                    return url;
                }).catch(() => null));
            }
            return imagePromises.get(imageId);
        }

        function avatar(participant, modifier = "") {
            const wrapper = element("span", `season-avatar ${modifier}`.trim());
            const image = element("img");
            image.width = 96;
            image.height = 96;
            image.loading = "lazy";
            image.decoding = "async";
            image.alt = `Foto de ${participant.name}`;
            image.hidden = true;
            const fallback = element("span", "season-avatar-fallback", initials(participant.name));
            fallback.setAttribute("aria-hidden", "true");
            wrapper.append(image, fallback);
            const generation = renderGeneration;
            imageUrl(participant.imageId).then((url) => {
                if (generation !== renderGeneration || !image.isConnected) return;
                if (url) image.src = url;
                else if (participant.catalogPhotoUrl) image.src = participant.catalogPhotoUrl;
                else return;
                image.hidden = false;
                fallback.hidden = true;
            });
            return wrapper;
        }

        function participantButton(participant) {
            const button = element("button", "season-participant-link", participant.name);
            button.type = "button";
            button.dataset.seasonParticipantId = participant.id;
            return button;
        }

        function breakdownButton(entry, kind = "season") {
            const button = element("button", "season-breakdown-button", "Ver desglose");
            button.type = "button";
            button.dataset.seasonBreakdownKind = kind;
            button.dataset.participantId = entry.participantId;
            button.dataset.gender = entry.gender;
            if (kind === "season") button.dataset.categoryId = entry.categoryId;
            return button;
        }

        function emptyState(title, copy) {
            const box = element("div", "season-empty-state");
            box.append(element("strong", "", title), element("p", "", copy));
            return box;
        }

        function renderMode(model, target) {
            const weekCount = model.overview.scope.weekIds.length;
            const live = model.overview.isLivePreview;
            target.mode.textContent = live ? "Vista previa de temporada" : "Resultados oficiales";
            target.period.textContent = `${weekCount} semana${weekCount === 1 ? "" : "s"} ${live ? "incluidas" : "cerradas"}`;
            target.liveStatus.hidden = !live;
        }

        function grandWinnerCard(grandStanding) {
            const card = element("article", `season-grand-card season-grand-card--${grandStanding.gender}`);
            card.append(
                element("p", "micro-label", grandStanding.gender === "female" ? "Premio femenino" : "Premio masculino"),
                element("h3", "", grandStanding.gender === "female" ? "Ganadora de la temporada" : "Ganador de la temporada")
            );
            if (grandStanding.winners.length === 0) {
                card.append(emptyState("Sin ganador oficial", "Aún no hay una categoría con cinco semanas evaluadas."));
                return card;
            }
            if (grandStanding.winners.length > 1) {
                card.append(element("span", "season-joint-label", grandStanding.gender === "female" ? "Ganadoras conjuntas" : "Ganadores conjuntos"));
            }
            const winners = element("div", "season-grand-winners");
            grandStanding.winners.forEach((winner) => {
                const item = element("div", "season-grand-person");
                const identity = element("div", "season-grand-identity");
                const copy = element("div");
                copy.append(participantButton(winner.participant), element("span", "", winner.group?.name || "Solista"));
                identity.append(avatar(winner.participant, "season-avatar--grand"), copy);
                const best = `${categoryLabel(winner.bestCategory.categoryId)} ${decimal(winner.bestCategory.seasonScore)}`;
                const second = winner.secondBestCategory
                    ? `${categoryLabel(winner.secondBestCategory.categoryId)} ${decimal(winner.secondBestCategory.seasonScore)}`
                    : "Única categoría elegible";
                item.append(
                    identity,
                    element("strong", "season-grand-score", decimal(winner.grandScore)),
                    element("p", "season-grand-basis", `${best} · ${second}`),
                    breakdownButton(winner, "grand")
                );
                winners.append(item);
            });
            card.append(winners);
            return card;
        }

        function renderGrandWinners(model) {
            const fragment = document.createDocumentFragment();
            ["female", "male"].forEach((targetGender) => {
                const standing = model.overview.grandStandings.genders.find((item) => item.gender === targetGender);
                fragment.append(grandWinnerCard(standing));
            });
            elements.grandGrid.replaceChildren(fragment);
        }

        function categoryWinnerRow(item) {
            const row = element("div", "season-category-winner-row");
            row.append(element("span", "season-category-gender", genderLabel(item.gender)));
            if (item.winners.length === 0) {
                row.append(element("span", "season-category-no-winner", "Sin persona clasificada"));
                return row;
            }
            const identity = element("div", "season-category-winner-identity");
            item.winners.forEach((winner) => identity.append(participantButton(winner.participant)));
            const first = item.winners[0];
            row.append(
                identity,
                element("strong", "", decimal(first.seasonScore)),
                item.isJointWinner ? element("span", "season-joint-mini", "Conjunto") : element("span", "season-joint-mini", "")
            );
            return row;
        }

        function renderCategoryWinners(model) {
            const fragment = document.createDocumentFragment();
            constants.CATEGORIES.forEach((category) => {
                const card = element("article", "season-category-winner-card");
                card.dataset.category = category.id;
                card.append(element("h3", "", category.label));
                ["female", "male"].forEach((targetGender) => {
                    const item = model.overview.categoryWinners.find((winner) => (
                        winner.categoryId === category.id && winner.gender === targetGender
                    ));
                    card.append(categoryWinnerRow(item));
                });
                fragment.append(card);
            });
            elements.categoryWinners.replaceChildren(fragment);
        }

        function podiumCard(entry) {
            const card = element("article", "season-podium-card");
            card.dataset.rank = entry.rank;
            const rank = element("span", "season-podium-rank", `#${entry.rank}`);
            const identity = element("div", "season-podium-identity");
            identity.append(
                avatar(entry.participant, "season-avatar--podium"),
                participantButton(entry.participant),
                element("span", "", entry.group?.name || "Solista")
            );
            card.append(
                rank,
                identity,
                element("strong", "season-podium-score", decimal(entry.seasonScore)),
                element("span", "season-score-label", "Puntuación de temporada"),
                element("p", "season-podium-meta", `${entry.weeksEvaluated} semanas · ${entry.wins} victorias · ${entry.topThreeAppearances} Top 3`),
                breakdownButton(entry)
            );
            if (entry.tied) card.append(element("span", "season-tie-label", "Empate real"));
            return card;
        }

        function tableCell(label, content) {
            const cell = element("td");
            cell.dataset.label = label;
            if (content instanceof Node) cell.append(content);
            else cell.textContent = String(content);
            return cell;
        }

        function eligibleRow(entry) {
            const row = element("tr");
            const identity = element("div", "season-table-identity");
            const copy = element("div");
            copy.append(participantButton(entry.participant), element("small", "", entry.group?.name || "Solista"));
            identity.append(avatar(entry.participant, "season-avatar--table"), copy);
            const rankText = entry.tied ? `#${entry.rank} · Empate` : `#${entry.rank}`;
            row.append(
                tableCell("Puesto", rankText),
                tableCell("Participante", identity),
                tableCell("Puntuación", decimal(entry.seasonScore)),
                tableCell("Semanas", entry.weeksEvaluated),
                tableCell("Victorias", entry.wins),
                tableCell("Top 3", entry.topThreeAppearances),
                tableCell("Promedio", `${decimal(entry.averageWeeklyPoints, 2)} pts`),
                tableCell("Tasa de destacados", `${decimal(entry.components.standoutRate)}%`),
                tableCell("Detalle", breakdownButton(entry))
            );
            return row;
        }

        function provisionalCard(entry) {
            const card = element("article", "season-provisional-card");
            const identity = element("div", "season-provisional-identity");
            const copy = element("div");
            copy.append(participantButton(entry.participant), element("span", "", entry.group?.name || "Solista"));
            identity.append(avatar(entry.participant, "season-avatar--table"), copy);
            card.append(
                element("span", "season-provisional-badge", "Provisional"),
                identity,
                element("strong", "season-provisional-score", decimal(entry.seasonScore)),
                element("p", "", `${entry.weeksEvaluated} de ${season.MINIMUM_ELIGIBLE_WEEKS} semanas evaluadas`),
                breakdownButton(entry)
            );
            return card;
        }

        function renderStanding(model) {
            const standing = model.standing;
            elements.standingKicker.textContent = `${categoryLabel(standing.categoryId)} · ${genderLabel(standing.gender)}`;
            const classifiedNoun = standing.gender === "female" ? "clasificadas" : "clasificados";
            elements.standingCount.textContent = `${standing.eligible.length} ${classifiedNoun}`;

            const podium = document.createDocumentFragment();
            standing.topThree.forEach((entry) => podium.append(podiumCard(entry)));
            elements.podium.replaceChildren(standing.topThree.length
                ? podium
                : emptyState("Top 3 pendiente", "Aún no hay participantes con cinco semanas evaluadas."));

            const rows = document.createDocumentFragment();
            standing.eligible.forEach((entry) => rows.append(eligibleRow(entry)));
            elements.eligibleBody.replaceChildren(rows);
            elements.eligibleEmpty.hidden = standing.eligible.length > 0;

            const provisional = document.createDocumentFragment();
            standing.provisional.forEach((entry) => provisional.append(provisionalCard(entry)));
            elements.provisionalList.replaceChildren(standing.provisional.length
                ? provisional
                : emptyState("Sin provisionales", "No hay evaluaciones por debajo del mínimo en esta selección."));
        }

        function renderClassificationReview() {
            const state = getState();
            const current = classifications.currentSeason(state);
            const candidates = classifications.categoryCandidates(state, categoryId, classificationGender);
            const readyCount = candidates.filter((item) => item.evidence.ready && item.status !== "classified").length;
            const waitingCount = candidates.filter((item) => item.evidence.meetsEvidence && !item.evidence.reviewOpen
                && item.status !== "classified").length;
            const observingCount = candidates.filter((item) => item.status === "observation" && !item.evidence.meetsEvidence).length;
            elements.classificationSummary.textContent = `${readyCount} listo${readyCount === 1 ? "" : "s"} para revisión · ${waitingCount} esperan el próximo cierre trimestral · ${observingCount} en observación acumulando evidencia.`;
            elements.classificationEmpty.hidden = candidates.length > 0;
            const fragment = document.createDocumentFragment();
            candidates.forEach((candidate) => {
                const card = element("article", "classification-candidate");
                const heading = element("div", "classification-candidate__heading");
                const identity = element("div");
                identity.append(element("strong", "", candidate.participant.name), element("span", "", candidate.participant.groupId
                    ? state.groups.find((group) => group.id === candidate.participant.groupId)?.name || "Grupo desconocido" : "Solista"));
                const statusText = candidate.status === "classified" ? "Clasificado"
                    : candidate.status === "paused" ? "En pausa"
                        : candidate.evidence.ready ? "Listo para revisión"
                            : candidate.evidence.meetsEvidence ? "Espera revisión trimestral"
                                : !candidate.weeksWithVotes && candidate.nominatedWeeks ? "Prenominación semanal" : "En observación";
                heading.append(identity, element("span", `classification-state classification-state--${candidate.status}`, statusText));
                card.append(heading);
                const evidence = candidate.evidence;
                const average = evidence.weeksEvaluated ? `${decimal(evidence.averagePoints, 1)}/6` : "Sin promedio";
                const criteria = [
                    ["Créditos de semanas cerradas", `${evidence.weekCredits} de ${evidence.minimumWeeks}`,
                        evidence.weekCredits >= evidence.minimumWeeks],
                    ["Promedio semanal", `${average} · mínimo ${decimal(evidence.minimumAveragePoints, 1)}`,
                        evidence.weeksEvaluated > 0 && evidence.averagePoints >= evidence.minimumAveragePoints],
                    ["Tipos de evidencia", `${evidence.evidenceTypes.length} de ${evidence.minimumEvidenceTypes}`,
                        evidence.evidenceTypes.length >= evidence.minimumEvidenceTypes]
                ];
                const checklist = element("ul", "classification-checklist");
                for (const [label, value, complete] of criteria) {
                    const row = element("li", "classification-checklist__row");
                    row.dataset.complete = String(complete);
                    row.append(element("span", "", label), element("strong", "", value),
                        element("span", "classification-checklist__state", complete ? "Cumplido" : "Pendiente"));
                    checklist.append(row);
                }
                card.append(checklist);
                if (evidence.weeksEvaluated) {
                    card.append(element("p", "classification-review-progress",
                        `Con un voto: ${evidence.weeksEvaluated - evidence.sharedWeeks} · Con ambos votos: ${evidence.sharedWeeks}`));
                }
                if (candidate.nominatedWeeks) {
                    card.append(element("p", "classification-review-progress", `Veces en la lista semanal: ${candidate.nominatedWeeks}`));
                }
                const pendingWeeks = candidate.weeksWithVotes - candidate.evidence.weeksEvaluated;
                if (pendingWeeks > 0 && candidate.status !== "paused") {
                    card.append(element("p", "classification-review-progress",
                        `${pendingWeeks} semana(s) con evaluaciones que aún deben cerrarse para sumar créditos.`));
                }
                if (candidate.evidence.reviewOpen && candidate.status !== "classified") {
                    card.append(element("p", "classification-review-progress", `Periodo de revisión abierto: ${candidate.evidence.reviewPeriod}`));
                }
                if (candidate.evidence.topTags.length) {
                    const tags = element("div", "classification-candidate__tags");
                    tags.append(element("span", "micro-label", "Motivos recurrentes"));
                    candidate.evidence.topTags.forEach(({ tag, count }) => tags.append(element("span", "tag-chip", `${tag.name} · ${count}`)));
                    card.append(tags);
                }
                const review = candidate.requestedStatus;
                if (review) card.append(element("p", "classification-review-progress",
                    `${review === "paused" ? "Pausa" : "Clasificación"} en revisión · ${candidate.confirmedBy.length}/2 votos: ${candidate.confirmedBy.map((id) => id.toUpperCase()).join(", ") || "ninguno"}`));
                const actions = element("div", "classification-candidate__actions");
                const action = candidate.status === "classified" ? "paused" : "classified";
                const eligibleForAction = action === "paused" ? candidate.evidence.reviewOpen : candidate.evidence.ready;
                if (eligibleForAction) constants.VOTER_IDS.forEach((voterId) => {
                    const button = element("button", "button button--secondary",
                        candidate.confirmedBy.includes(voterId) && review === action
                            ? `${voterId.toUpperCase()} · confirmado` : `${action === "paused" ? "Pausar" : "Confirmar"} ${voterId.toUpperCase()}`);
                    button.type = "button";
                    button.dataset.classificationParticipant = candidate.participant.id;
                    button.dataset.classificationVoter = voterId;
                    button.dataset.classificationAction = action;
                    button.disabled = !canWrite() || !eligibleForAction
                        || (candidate.confirmedBy.includes(voterId) && review === action);
                    actions.append(button);
                });
                if (actions.childElementCount) card.append(actions);
                fragment.append(card);
            });
            elements.classificationList.replaceChildren(fragment);
            elements.classificationSeasonLabel.textContent = current?.label || "Sin temporada";
            elements.classificationPeriodLabel.textContent = `Periodo de revisión: ${classifications.currentReviewPeriod(state) || "esperando cierre trimestral"}`;
        }

        function renderClassificationCriteria() {
            const state = getState();
            const current = classifications.currentSeason(state);
            const canEditCriteria = canWrite() && Boolean(current);
            elements.weeklyTiebreakForm.elements.priority.value = state.settings.weeklyTieBreakPriority || "voters";
            elements.weeklyTiebreakForm.elements.priority.disabled = !canWrite();
            elements.weeklyTiebreakForm.querySelector("button[type=submit]").disabled = !canWrite();
            const fields = document.createDocumentFragment();
            constants.CATEGORIES.forEach(({ id, label }) => {
                const criteria = classifications.criteriaFor(state, id);
                const row = element("div", "classification-criteria-row");
                row.append(element("strong", "", categoryLabel(id)));
                row.append(element("p", "classification-rubric", constants.CATEGORY_RUBRICS[id]));
                const weeksLabel = element("label", "", "Créditos de semanas");
                const weeks = element("input"); weeks.type = "number"; weeks.min = "1"; weeks.max = "52"; weeks.step = "1";
                weeks.name = `${id}-weeks`; weeks.value = criteria.minimumWeeks; weeks.required = true;
                weeks.disabled = !canEditCriteria; weeksLabel.append(weeks);
                const pointsLabel = element("label", "", "Promedio mínimo / 6");
                const points = element("input"); points.type = "number"; points.min = "0"; points.max = "6"; points.step = "0.1";
                points.name = `${id}-points`; points.value = criteria.minimumAveragePoints; points.required = true;
                points.disabled = !canEditCriteria; pointsLabel.append(points);
                const evidenceLabel = element("label", "", "Tipos de evidencia distintos");
                const evidence = element("input"); evidence.type = "number"; evidence.min = "1";
                evidence.max = String(constants.EVIDENCE_TYPES.length); evidence.step = "1";
                evidence.name = `${id}-evidence`; evidence.value = criteria.minimumEvidenceTypes; evidence.required = true;
                evidence.disabled = !canEditCriteria; evidenceLabel.append(evidence);
                row.append(weeksLabel, pointsLabel, evidenceLabel); fields.append(row);
            });
            elements.classificationCriteriaFields.replaceChildren(fields);
            elements.classificationCriteriaStatus.hidden = Boolean(current);
            elements.classificationCriteriaStatus.textContent = current ? "" : "Abre una temporada para ajustar sus criterios de clasificación.";
            elements.classificationCriteriaForm.querySelector("button[type=submit]").disabled = !canEditCriteria;
        }

        function breakdownMetric(label, value, weight, contribution) {
            const row = element("div", "season-breakdown-metric");
            const heading = element("div", "season-breakdown-metric-heading");
            heading.append(element("strong", "", label), element("span", "", `${decimal(value)} / 100`));
            const track = element("span", "season-breakdown-track");
            const bar = element("span", "season-breakdown-bar");
            bar.style.width = `${Math.max(0, Math.min(100, value))}%`;
            track.append(bar);
            row.append(
                heading,
                track,
                element("p", "", `Peso ${Math.round(weight * 100)}% · aporta ${decimal(contribution, 2)} puntos`)
            );
            return row;
        }

        function openSeasonBreakdown(entry) {
            const content = document.createDocumentFragment();
            const heading = element("h2", "", entry.participant.name);
            heading.id = "season-breakdown-title";
            content.append(
                element("p", "micro-label", `${categoryLabel(entry.categoryId)} · ${genderLabel(entry.gender)}`),
                heading,
                element("p", "season-dialog-subtitle", entry.group?.name || "Solista")
            );
            const score = element("div", "season-dialog-score");
            score.append(element("span", "", entry.eligible ? "Puntuación de temporada" : "Puntuación provisional"), element("strong", "", decimal(entry.seasonScore)));
            content.append(score);
            const metrics = element("div", "season-breakdown-metrics");
            metrics.append(
                breakdownMetric("Rendimiento promedio", entry.components.averagePerformance, season.SEASON_SCORE_WEIGHTS.averagePerformance, entry.contributions.averagePerformance),
                breakdownMetric("Tasa de victorias", entry.components.winRate, season.SEASON_SCORE_WEIGHTS.winRate, entry.contributions.winRate),
                breakdownMetric("Tasa de Top 3", entry.components.topThreeRate, season.SEASON_SCORE_WEIGHTS.topThreeRate, entry.contributions.topThreeRate),
                breakdownMetric("Tasa de destacados", entry.components.standoutRate, season.SEASON_SCORE_WEIGHTS.standoutRate, entry.contributions.standoutRate)
            );
            content.append(metrics, element("p", "season-dialog-footnote",
                `${entry.weeksEvaluated} semanas · ${entry.wins} victorias · ${entry.topThreeAppearances} Top 3 · ${entry.standoutVotes}/${entry.possibleStandoutVotes} votos destacados.`));
            if (!entry.eligible) content.append(element("p", "season-dialog-warning", `Provisional: necesita ${season.MINIMUM_ELIGIBLE_WEEKS - entry.weeksEvaluated} semana${season.MINIMUM_ELIGIBLE_WEEKS - entry.weeksEvaluated === 1 ? "" : "s"} más para clasificar.`));
            elements.breakdownContent.replaceChildren(content);
            elements.dialog.showModal();
        }

        function openGrandBreakdown(entry) {
            const content = document.createDocumentFragment();
            const heading = element("h2", "", entry.participant.name);
            heading.id = "season-breakdown-title";
            content.append(
                element("p", "micro-label", entry.gender === "female" ? "Ganadora de la temporada" : "Ganador de la temporada"),
                heading,
                element("p", "season-dialog-subtitle", entry.group?.name || "Solista")
            );
            const score = element("div", "season-dialog-score season-dialog-score--grand");
            score.append(element("span", "", "Puntuación general"), element("strong", "", decimal(entry.grandScore)));
            content.append(score);
            const categories = element("div", "season-grand-breakdown");
            const best = element("article", "");
            best.append(
                element("span", "", entry.secondBestCategory ? "95% · Mejor categoría" : "Única categoría elegible"),
                element("strong", "", categoryLabel(entry.bestCategory.categoryId)),
                element("b", "", decimal(entry.bestCategory.seasonScore))
            );
            categories.append(best);
            if (entry.secondBestCategory) {
                const second = element("article", "");
                second.append(
                    element("span", "", "5% · Segunda categoría"),
                    element("strong", "", categoryLabel(entry.secondBestCategory.categoryId)),
                    element("b", "", decimal(entry.secondBestCategory.seasonScore))
                );
                categories.append(second);
            }
            content.append(categories, element("p", "season-dialog-footnote", entry.secondBestCategory
                ? "Puntuación general = 95% de la mejor categoría + 5% de la segunda categoría elegible."
                : "Basado en su única categoría elegible; no existe penalización por competir en una sola categoría."));
            elements.breakdownContent.replaceChildren(content);
            elements.dialog.showModal();
        }

        function openBreakdown(button) {
            if (!currentModel) return;
            const participantId = button.dataset.participantId;
            if (button.dataset.seasonBreakdownKind === "grand") {
                const grand = currentModel.overview.grandStandings.genders
                    .find((item) => item.gender === button.dataset.gender)?.entries
                    .find((entry) => entry.participantId === participantId);
                if (grand) openGrandBreakdown(grand);
                return;
            }
            const standing = season.findStanding(
                currentModel.overview.allStandings,
                button.dataset.categoryId,
                button.dataset.gender
            );
            const entry = [...standing.eligible, ...standing.provisional]
                .find((item) => item.participantId === participantId);
            if (entry) openSeasonBreakdown(entry);
        }

        function selectCategory(nextCategoryId, focus = false) {
            if (!constants.CATEGORIES.some((category) => category.id === nextCategoryId)) return;
            categoryId = nextCategoryId;
            elements.categoryTabs.forEach((tab) => {
                const selected = tab.dataset.seasonCategory === categoryId;
                tab.setAttribute("aria-selected", String(selected));
                tab.tabIndex = selected ? 0 : -1;
            });
            elements.classificationCategoryTabs.forEach((tab) => {
                const selected = tab.dataset.classificationCategory === categoryId;
                tab.setAttribute("aria-selected", String(selected)); tab.tabIndex = selected ? 0 : -1;
            });
            currentModel = createViewModel(getState(), { includeOpen, categoryId, gender });
            renderStanding(currentModel);
            renderClassificationReview();
            if (focus) elements.categoryTabs.find((tab) => tab.dataset.seasonCategory === categoryId)?.focus();
        }

        function selectGender(nextGender) {
            if (!constants.GENDERS.includes(nextGender)) return;
            gender = nextGender;
            elements.genderButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.seasonGender === gender)));
            currentModel = createViewModel(getState(), { includeOpen, categoryId, gender });
            renderStanding(currentModel);
            renderClassificationReview();
        }

        function render() {
            renderGeneration += 1;
            revokeImages();
            const startedAt = performance.now();
            currentModel = createViewModel(getState(), { includeOpen, categoryId, gender });
            if (activeView === "classification") {
                renderClassificationReview();
            } else if (activeView === "rankings") {
                renderMode(currentModel, {
                    mode: elements.rankingsMode,
                    period: elements.rankingsPeriod,
                    liveStatus: elements.rankingsLiveStatus
                });
                renderStanding(currentModel);
                renderClassificationReview();
            } else {
                renderMode(currentModel, {
                    mode: elements.seasonMode,
                    period: elements.seasonPeriod,
                    liveStatus: elements.seasonLiveStatus
                });
                renderGrandWinners(currentModel);
                renderCategoryWinners(currentModel);
            }
            const duration = performance.now() - startedAt;
            const renderTime = activeView === "rankings" ? elements.rankingsRenderTime : elements.seasonRenderTime;
            renderTime.textContent = `Derivado en ${decimal(duration, 0)} ms · sin datos persistidos`;
        }

        function changeLivePreview(event) {
            includeOpen = event.currentTarget.checked;
            elements.seasonIncludeOpen.checked = includeOpen;
            elements.rankingsIncludeOpen.checked = includeOpen;
            render();
        }

        elements.seasonIncludeOpen.addEventListener("change", changeLivePreview);
        elements.rankingsIncludeOpen.addEventListener("change", changeLivePreview);
        elements.categoryTabs.forEach((tab, index) => {
            tab.addEventListener("click", () => selectCategory(tab.dataset.seasonCategory));
            tab.addEventListener("keydown", (event) => {
                let target = null;
                if (event.key === "ArrowRight") target = (index + 1) % elements.categoryTabs.length;
                if (event.key === "ArrowLeft") target = (index - 1 + elements.categoryTabs.length) % elements.categoryTabs.length;
                if (event.key === "Home") target = 0;
                if (event.key === "End") target = elements.categoryTabs.length - 1;
                if (target === null) return;
                event.preventDefault();
                selectCategory(elements.categoryTabs[target].dataset.seasonCategory, true);
            });
        });
        elements.genderButtons.forEach((button) => {
            button.addEventListener("click", () => selectGender(button.dataset.seasonGender));
        });
        elements.classificationCategoryTabs.forEach((tab) => tab.addEventListener("click", () => selectCategory(tab.dataset.classificationCategory)));
        elements.classificationGenderButtons.forEach((button) => button.addEventListener("click", () => {
            classificationGender = button.dataset.classificationGender;
            elements.classificationGenderButtons.forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
            renderClassificationReview();
        }));
        function handleViewClick(event) {
            const participant = event.target.closest("button[data-season-participant-id]");
            if (participant) {
                if (elements.dialog.open) elements.dialog.close();
                viewParticipant(participant.dataset.seasonParticipantId);
                return;
            }
            const breakdown = event.target.closest("button[data-season-breakdown-kind]");
            if (breakdown) openBreakdown(breakdown);
        }

        elements.seasonView.addEventListener("click", handleViewClick);
        elements.rankingsView.addEventListener("click", handleViewClick);
        elements.classificationList.addEventListener("click", (event) => {
            const button = event.target.closest("button[data-classification-participant]");
            if (!button || !canWrite()) return;
            try {
                const result = classifications.reviewClassification(getState(), button.dataset.classificationParticipant,
                    categoryId, button.dataset.classificationVoter, button.dataset.classificationAction);
                commitState(result.state);
                notify(result.completed
                    ? button.dataset.classificationAction === "paused" ? "Clasificación pausada; se conservó todo su historial." : "Clasificación confirmada por P1 y P2."
                    : `Revisión guardada para ${button.dataset.classificationVoter.toUpperCase()}; falta la otra confirmación.`);
            } catch (error) { notify(error.message, "error"); }
        });
        elements.classificationCriteriaForm.addEventListener("submit", (event) => {
            event.preventDefault();
            if (!canWrite()) return;
            try {
                const form = new FormData(elements.classificationCriteriaForm);
                let next = getState();
                constants.CATEGORIES.forEach(({ id }) => {
                    next = classifications.updateCriteria(next, id, {
                        minimumWeeks: form.get(`${id}-weeks`),
                        minimumAveragePoints: form.get(`${id}-points`),
                        minimumEvidenceTypes: form.get(`${id}-evidence`)
                    });
                });
                commitState(next);
                notify("Criterios de clasificación guardados por categoría.");
            } catch (error) { notify(error.message, "error"); }
        });
        elements.weeklyTiebreakForm.addEventListener("submit", (event) => {
            event.preventDefault();
            if (!canWrite()) return;
            try {
                const next = weekly.updateTieBreakPriority(getState(), elements.weeklyTiebreakForm.elements.priority.value);
                commitState(next);
                notify("Regla de desempate semanal guardada.");
            } catch (error) { notify(error.message, "error"); }
        });

        return Object.freeze({
            activate(viewId = "season") {
                activeView = viewId === "rankings" ? "rankings" : viewId === "classification" ? "classification" : viewId;
                if (viewId === "settings") renderClassificationCriteria();
                else render();
            }
        });
    }

    namespace.seasonView = Object.freeze({ createViewModel, createController });
    root.StatsV2 = namespace;
})(globalThis);
