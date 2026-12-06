(function defineSpotlightView(root) {
    "use strict";

    const namespace = root.StatsV2 || {};
    const constants = namespace.constants;
    const weekly = namespace.weekly;
    const spotlight = namespace.spotlight;
    const imageStorage = namespace.imageStorage;
    const ui = namespace.ui;

    if (!constants || !weekly || !spotlight || !imageStorage || !ui) {
        throw new Error("Stats V2 Spotlight dependencies did not load correctly.");
    }

    const { element, initials, categoryLabel, genderLabel } = ui;

    function genderAdjective(gender) {
        return gender === "female" ? "femenino" : "masculino";
    }

    function createController(options) {
        const getState = options.getState;
        const viewParticipant = options.viewParticipant;
        let selectedWeekId = "";
        let selectedSeasonId = "";
        let previousCurrentSeasonId = null;
        let selectedCategoryId = constants.CATEGORIES[0].id;
        let selectedGender = "female";
        let imageUrls = [];
        const elements = {
            view: document.getElementById("spotlight"),
            mode: document.getElementById("spotlight-mode"),
            intro: document.getElementById("spotlight-intro"),
            weekSelect: document.getElementById("spotlight-week-select"),
            seasonSelect: document.getElementById("spotlight-season-filter"),
            seasonContext: document.getElementById("spotlight-season-context"),
            empty: document.getElementById("spotlight-empty"),
            workspace: document.getElementById("spotlight-workspace"),
            categoryTabs: document.getElementById("spotlight-category-tabs"),
            genderSwitch: document.getElementById("spotlight-gender-switch"),
            resultKicker: document.getElementById("spotlight-result-kicker"),
            resultTitle: document.getElementById("spotlight-result-title"),
            weekRange: document.getElementById("spotlight-week-range"),
            praised: document.getElementById("spotlight-praised"),
            praisedName: document.getElementById("spotlight-praised-name"),
            praisedCount: document.getElementById("spotlight-praised-count"),
            topSection: document.getElementById("spotlight-top-section"),
            topTitle: document.getElementById("spotlight-top-title"),
            winnerCopy: document.getElementById("spotlight-winner-copy"),
            podium: document.getElementById("spotlight-podium"),
            rankingSummary: document.getElementById("spotlight-ranking-summary"),
            rankingList: document.getElementById("spotlight-ranking-list"),
            resultEmpty: document.getElementById("spotlight-result-empty"),
            recapCopy: document.getElementById("spotlight-recap-copy"),
            recapGrid: document.getElementById("spotlight-recap-grid")
        };

        function revokeImages() {
            imageUrls.forEach((url) => URL.revokeObjectURL(url));
            imageUrls = [];
        }

        function resolveCatalogPhoto(participant) {
            if (participant.catalogPhotoUrl) return participant.catalogPhotoUrl;
            const state = getState();
            const group = state.groups.find((item) => item.id === participant.groupId)?.name || null;
            const normalize = (name) => String(name || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
            const entry = namespace.participantCatalog?.entries.find((item) => (
                normalize(item.name) === normalize(participant.name) && normalize(item.group) === normalize(group)
            ));
            return entry ? namespace.participantCatalog.catalogPhotoUrl(entry) : null;
        }

        async function loadPhoto(participant, image, fallback) {
            const catalogUrl = resolveCatalogPhoto(participant);
            let customUrl = null;
            if (participant.imageId) {
                try {
                    const record = await imageStorage.getImage(participant.imageId);
                    if (!image.isConnected) return;
                    if (record?.blob) {
                        customUrl = URL.createObjectURL(record.blob);
                        imageUrls.push(customUrl);
                    }
                } catch {
                    if (!image.isConnected) return;
                }
            }

            image.addEventListener("load", () => {
                image.classList.add("is-loaded");
                fallback.hidden = true;
            }, { once: true });
            image.addEventListener("error", () => {
                if (customUrl && catalogUrl) {
                    customUrl = null;
                    image.src = catalogUrl;
                }
            });
            const source = customUrl || catalogUrl;
            if (source) image.src = source;
        }

        function createPhoto(participant) {
            const photo = element("div", "spotlight-photo");
            const image = element("img");
            image.width = 96;
            image.height = 96;
            image.loading = "lazy";
            image.decoding = "async";
            image.alt = `Foto de ${participant.name}`;
            image.className = "spotlight-photo-image";
            const fallback = element("span", "", initials(participant.name));
            photo.append(image, fallback);
            loadPhoto(participant, image, fallback);
            return photo;
        }

        function appendMetrics(container, item) {
            const meta = element("div", "spotlight-result-meta");
            meta.append(
                element("strong", "spotlight-points", `${item.metrics.weeklyPoints} pts`),
                element("span", "spotlight-metric", `${item.metrics.votersCount} voto${item.metrics.votersCount === 1 ? "" : "s"}`),
                element("span", "spotlight-metric", `${item.metrics.standoutCount} destacado${item.metrics.standoutCount === 1 ? "" : "s"}`)
            );
            if (item.badge) meta.append(element("span", `spotlight-badge spotlight-badge--${item.badge.id}`, item.badge.label));
            if (item.tied) meta.append(element("span", "spotlight-badge", "Empate"));
            container.append(meta);
        }

        function appendReasons(container, item) {
            if (!item.topReasonTags.length) return;
            const reasons = element("div", "spotlight-reasons");
            reasons.setAttribute("aria-label", "Motivos semanales principales");
            item.topReasonTags.forEach((reason) => {
                reasons.append(element("span", "spotlight-reason", `${reason.tag.name}${reason.count > 1 ? ` ×${reason.count}` : ""}`));
            });
            container.append(reasons);
        }

        function participantButton(participantId) {
            const button = element("button", "button button--quiet spotlight-view-button", "Ver perfil");
            button.type = "button";
            button.dataset.spotlightParticipantId = participantId;
            return button;
        }

        function createPodiumCard(item) {
            const card = element("article", "spotlight-card");
            card.dataset.rank = String(item.rank);
            const body = element("div", "spotlight-card-body");
            body.append(
                element("p", "spotlight-rank", `Puesto ${item.rank}`),
                element("h3", "", item.participant.name),
                element("p", "spotlight-group", item.group?.name || "Solista / Sin grupo")
            );
            appendMetrics(body, item);
            appendReasons(body, item);
            body.append(participantButton(item.participant.id));
            card.append(createPhoto(item.participant), body);
            return card;
        }

        function createRankingRow(item) {
            const row = element("article", "spotlight-row");
            row.append(element("span", "spotlight-row-rank", String(item.rank)), createPhoto(item.participant));
            const identity = element("div", "spotlight-row-identity");
            identity.append(
                element("h3", "", item.participant.name),
                element("p", "spotlight-group", item.group?.name || "Solista / Sin grupo")
            );
            const details = element("div", "spotlight-row-details");
            appendMetrics(details, item);
            appendReasons(details, item);
            row.append(identity, details, participantButton(item.participant.id));
            return row;
        }

        function renderWeekOptions(state) {
            const seasons = [...(state.seasons || [])].sort((left, right) => (
                right.label.localeCompare(left.label, "es", { numeric: true })
            ));
            if (!selectedSeasonId || selectedSeasonId === previousCurrentSeasonId) {
                selectedSeasonId = state.settings.currentSeasonId || "all-time";
            }
            previousCurrentSeasonId = state.settings.currentSeasonId;
            if (selectedSeasonId !== "all-time" && !seasons.some((item) => item.id === selectedSeasonId)) {
                selectedSeasonId = state.settings.currentSeasonId || "all-time";
            }
            const seasonFragment = document.createDocumentFragment();
            const allTime = element("option", "", "Todos los tiempos");
            allTime.value = "all-time";
            seasonFragment.append(allTime);
            seasons.forEach((record) => {
                const option = element("option", "", `${record.label} · ${record.status === "OPEN" ? "En curso" : "Cerrada"}`);
                option.value = record.id;
                seasonFragment.append(option);
            });
            elements.seasonSelect.replaceChildren(seasonFragment);
            elements.seasonSelect.value = selectedSeasonId;
            const seasonRecord = seasons.find((item) => item.id === selectedSeasonId);
            elements.seasonContext.textContent = `${seasonRecord?.label || "Todos los tiempos"} · Resultados semanales`;
            const scopedWeekIds = selectedSeasonId === "all-time" ? null : new Set(seasonRecord?.weekIds || []);
            const weeks = [...state.weeks]
                .filter((week) => scopedWeekIds === null || scopedWeekIds.has(week.id))
                .sort((left, right) => right.id.localeCompare(left.id));
            if (!weeks.some((week) => week.id === selectedWeekId)) {
                selectedWeekId = selectedSeasonId === state.settings.currentSeasonId
                    && state.settings.activeWeekId && weeks.some((week) => week.id === state.settings.activeWeekId)
                    ? state.settings.activeWeekId
                    : weeks[0]?.id || "";
            }
            const fragment = document.createDocumentFragment();
            if (weeks.length === 0) {
                const empty = element("option", "", seasonRecord ? `Aún no hay semanas en ${seasonRecord.label}` : "Aún no hay semanas");
                empty.value = "";
                fragment.append(empty);
            } else {
                weeks.forEach((week) => {
                    const option = element("option", "", `${weekly.seasonWeekLabel(state, week)} · ${week.status === "OPEN" ? "ABIERTA" : "CERRADA"}`);
                    option.value = week.id;
                    fragment.append(option);
                });
            }
            elements.weekSelect.replaceChildren(fragment);
            elements.weekSelect.value = selectedWeekId;
        }

        function renderTabs() {
            const fragment = document.createDocumentFragment();
            constants.CATEGORIES.forEach((category, index) => {
                const button = element("button", "", category.label);
                button.type = "button";
                button.id = `spotlight-tab-${category.id}`;
                button.dataset.spotlightCategory = category.id;
                button.setAttribute("role", "tab");
                button.setAttribute("aria-selected", String(category.id === selectedCategoryId));
                button.tabIndex = category.id === selectedCategoryId ? 0 : -1;
                button.addEventListener("keydown", (event) => {
                    let target = null;
                    if (event.key === "ArrowRight") target = (index + 1) % constants.CATEGORIES.length;
                    if (event.key === "ArrowLeft") target = (index - 1 + constants.CATEGORIES.length) % constants.CATEGORIES.length;
                    if (event.key === "Home") target = 0;
                    if (event.key === "End") target = constants.CATEGORIES.length - 1;
                    if (target === null) return;
                    event.preventDefault();
                    selectedCategoryId = constants.CATEGORIES[target].id;
                    render();
                    requestAnimationFrame(() => document.getElementById(`spotlight-tab-${selectedCategoryId}`)?.focus());
                });
                fragment.append(button);
            });
            elements.categoryTabs.replaceChildren(fragment);
        }

        function renderRecap(state, result) {
            const overview = spotlight.deriveWeeklyOverview(state, selectedWeekId);
            elements.recapCopy.textContent = overview.mode === "OFFICIAL" ? "Resumen semanal oficial" : "Resumen en vivo · provisional";
            const fragment = document.createDocumentFragment();
            overview.categories.forEach(({ category, results }) => {
                const card = element("article", "spotlight-recap-card");
                const button = element("button", "", category.label);
                button.type = "button";
                button.dataset.spotlightRecapCategory = category.id;
                button.append(element("span", "", "→"));
                card.append(button);
                results.forEach(({ gender, winners, evaluatedCount, debutOfWeek, mostImproved, disagreements }) => {
                    const line = element("div", "spotlight-recap-result");
                    line.append(element("span", "", genderLabel(gender)));
                    if (winners.length > 0) {
                        const winnerList = element("span", "spotlight-recap-winners");
                        winners.forEach((winner) => {
                            const winnerButton = element("button", "", winner.participant.name);
                            winnerButton.type = "button";
                            winnerButton.dataset.spotlightParticipantId = winner.participant.id;
                            winnerList.append(winnerButton);
                        });
                        line.append(winnerList);
                    } else {
                        line.append(element("strong", "", evaluatedCount > 0 ? "Sin ganador" : "Sin resultados"));
                    }
                    card.append(line);
                    if (debutOfWeek) {
                        const debut = element("p", "spotlight-recap-honour");
                        debut.append(element("span", "", "Debut"));
                        const debutButton = element("button", "", debutOfWeek.participant.name);
                        debutButton.type = "button"; debutButton.dataset.spotlightParticipantId = debutOfWeek.participant.id;
                        debut.append(debutButton); card.append(debut);
                    }
                    mostImproved.forEach((entry) => {
                        const improved = element("p", "spotlight-recap-honour");
                        improved.append(element("span", "", "Mayor mejora"));
                        const improvedButton = element("button", "", `${entry.participant.name} · +${entry.delta} pts`);
                        improvedButton.type = "button"; improvedButton.dataset.spotlightParticipantId = entry.participant.id;
                        improved.append(improvedButton); card.append(improved);
                    });
                    if (disagreements.length) {
                        const review = element("p", "spotlight-recap-honour");
                        review.append(element("span", "", `Desacuerdos · ${disagreements.length}`));
                        disagreements.forEach((entry) => {
                            const button = element("button", "", entry.participant.name);
                            button.type = "button"; button.dataset.spotlightParticipantId = entry.participant.id;
                            review.append(button);
                        });
                        card.append(review);
                    }
                });
                fragment.append(card);
            });
            elements.recapGrid.replaceChildren(fragment);
            elements.view.dataset.category = result.categoryId;
        }

        function renderResults(state) {
            revokeImages();
            const result = spotlight.deriveSpotlightRanking(state, {
                weekId: selectedWeekId, categoryId: selectedCategoryId, gender: selectedGender
            });
            const isOfficial = result.mode === "OFFICIAL";
            elements.mode.textContent = isOfficial ? "Resultados oficiales" : "Resultados en vivo";
            elements.mode.className = `spotlight-mode spotlight-mode--${isOfficial ? "official" : "live"}`;
            elements.intro.textContent = isOfficial
                ? "Resultados de la semana cerrada."
                : "Vista provisional: cambia inmediatamente cuando se editan votos de la semana abierta.";
            elements.resultKicker.textContent = isOfficial ? "Ranking semanal oficial" : "Ranking en vivo · Provisional";
            elements.resultTitle.textContent = `${categoryLabel(selectedCategoryId)} ${genderAdjective(selectedGender)}`;
            elements.weekRange.textContent = `${weekly.seasonWeekLabel(getState(), result.week)} · ${weekly.formatWeekRange(result.week)} · America/Panama`;
            elements.winnerCopy.textContent = result.winners.length === 0
                ? "Aún no hay ganador"
                : result.winners.length > 1
                    ? `Empate en primer lugar: ${result.winners.map((item) => item.participant.name).join(" · ")}`
                    : `${selectedGender === "female" ? "Ganadora" : "Ganador"}: ${result.winners[0].participant.name}`;

            elements.praised.hidden = !result.mostPraisedSkill;
            if (result.mostPraisedSkill) {
                elements.praisedName.textContent = result.mostPraisedSkill.tag.name;
                elements.praisedCount.textContent = `${result.mostPraisedSkill.count} mención${result.mostPraisedSkill.count === 1 ? "" : "es"} semanal${result.mostPraisedSkill.count === 1 ? "" : "es"}`;
            }

            elements.topSection.hidden = result.topThree.length === 0;
            elements.topTitle.textContent = result.topThree.length === 1 ? "Primer puesto" : "Podio";
            const podium = document.createDocumentFragment();
            result.topThree.forEach((item) => podium.append(createPodiumCard(item)));
            elements.podium.replaceChildren(podium);
            const list = document.createDocumentFragment();
            result.items.forEach((item) => list.append(createRankingRow(item)));
            elements.rankingList.replaceChildren(list);
            elements.resultEmpty.hidden = result.items.length > 0;
            elements.rankingSummary.textContent = `${result.items.length} evaluado${result.items.length === 1 ? "" : "s"} · ${result.notEvaluatedCount} sin evaluar`;
            renderRecap(state, result);
        }

        function render() {
            const state = getState();
            renderWeekOptions(state);
            renderTabs();
            elements.genderSwitch.querySelectorAll("[data-spotlight-gender]").forEach((button) => {
                button.setAttribute("aria-pressed", String(button.dataset.spotlightGender === selectedGender));
            });
            const hasWeek = Boolean(selectedWeekId);
            elements.empty.hidden = hasWeek;
            elements.workspace.hidden = !hasWeek;
            if (!hasWeek) {
                revokeImages();
                elements.mode.textContent = "Sin semana";
                elements.mode.className = "spotlight-mode spotlight-mode--empty";
                return;
            }
            renderResults(state);
        }

        elements.weekSelect.addEventListener("change", () => {
            selectedWeekId = elements.weekSelect.value;
            render();
        });
        elements.seasonSelect.addEventListener("change", () => {
            selectedSeasonId = elements.seasonSelect.value;
            selectedWeekId = "";
            render();
        });
        elements.categoryTabs.addEventListener("click", (event) => {
            const button = event.target.closest("button[data-spotlight-category]");
            if (!button) return;
            selectedCategoryId = button.dataset.spotlightCategory;
            render();
        });
        elements.genderSwitch.addEventListener("click", (event) => {
            const button = event.target.closest("button[data-spotlight-gender]");
            if (!button) return;
            selectedGender = button.dataset.spotlightGender;
            render();
        });
        elements.view.addEventListener("click", (event) => {
            const participant = event.target.closest("button[data-spotlight-participant-id]");
            if (participant) viewParticipant(participant.dataset.spotlightParticipantId);
            const recap = event.target.closest("button[data-spotlight-recap-category]");
            if (recap) {
                selectedCategoryId = recap.dataset.spotlightRecapCategory;
                render();
                elements.categoryTabs.scrollIntoView({ block: "center" });
            }
        });

        return Object.freeze({ activate: render });
    }

    namespace.spotlightView = Object.freeze({ createController });
    root.StatsV2 = namespace;
})(globalThis);
