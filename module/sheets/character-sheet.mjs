import {
    TTB_SKILL_CATEGORIES
} from "../data/skill-catalog.mjs";

import {
    calculateCharacterDerivedValues
} from "../data/character-data.mjs";

import {
    openSkillTestDialog
} from "../ui/skill-test-dialog.mjs";

import {
    openSkillCustomizationDialog
} from "../ui/skill-customization-dialog.mjs";

import {
    openOverviewModifierDialog,
    openAddCharacteristicDialog
} from "../ui/overview-customization-dialog.mjs";

const SYSTEM_ID = "through-the-breach";

const ActorSheetV1 =
    foundry.appv1.sheets.ActorSheet;

const ASPECT_LABELS = {
    might: "Might",
    grace: "Grace",
    speed: "Speed",
    resilience: "Resilience",
    intellect: "Intellect",
    charm: "Charm",
    cunning: "Cunning",
    tenacity: "Tenacity"
};

const SKILL_COLUMN_LAYOUT = [
    {
        id: "knowledge",
        categories: [
            "academic",
            "expertise",
            "crafting"
        ]
    },
    {
        id: "action",
        categories: [
            "social",
            "training",
            "closeCombat",
            "rangedCombat"
        ]
    }
];

function prepareCharacteristics(characteristics) {
    if (!Array.isArray(characteristics)) {
        return [];
    }

    return characteristics
        .map(characteristic =>
            String(characteristic ?? "").trim()
        )
        .filter(Boolean);
}

function rowData(array, count, fallback = {}) {
    return Array.from({length: count}, (_, index) => ({
        index,
        data: array?.[index] ?? fallback
    }));
}

function formatModifier(value) {
    const number = Number(value ?? 0);

    return number > 0
        ? `+${number}`
        : String(number);
}

function prepareSkillModifierBreakdown(skill) {
    const manual =
        Number(
            skill.manualActingValueModifier ?? 0
        );

    return {
        total: manual,
        label: formatModifier(manual),
        tooltip:
            `Manual modifier: ${formatModifier(manual)}`
    };
}

function prepareSkillRows(skills, aspects) {
    return Array.from(skills ?? []).map(
        (skill, index) => {
            const rating =
                Number(skill.rating ?? 0);

            const aspectValue =
                Number(
                    aspects?.[skill.aspect] ?? 0
                );
            const modifierBreakdown =
                prepareSkillModifierBreakdown(skill);

            return {
                index,

                data: {
                    ...skill,
                    rating,
                    aspectValue,
                    aspectLabel:
                        ASPECT_LABELS[skill.aspect] ??
                        skill.aspect,
                    av:
                        rating +
                        aspectValue +
                        modifierBreakdown.total,

                    miscModifier:
                    modifierBreakdown.total,

                    miscModifierLabel:
                    modifierBreakdown.label,

                    miscModifierTooltip:
                    modifierBreakdown.tooltip,
                }
            };
        }
    );
}

function groupSkillRows(skillRows) {
    return Object.entries(
        TTB_SKILL_CATEGORIES
    ).map(([id, label]) => ({
        id,
        label,

        skills: skillRows.filter(
            (row) =>
                row.data.category === id
        )
    }));
}

function buildSkillColumns(skillGroups) {
    const groupsById = new Map(
        skillGroups.map(
            group => [group.id, group]
        )
    );

    return SKILL_COLUMN_LAYOUT.map(
        column => ({
            id: column.id,

            groups: column.categories
                .map(
                    category =>
                        groupsById.get(category)
                )
                .filter(Boolean)
        })
    );
}

export class TTBCharacterSheet extends ActorSheetV1 {
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: [SYSTEM_ID, "sheet", "actor", "ttb-character-sheet"],
            template: `systems/${SYSTEM_ID}/templates/actor/character-sheet.hbs`,
            width: 900,
            height: 760,
            left: 120,
            top: 80,
            resizable: true,
            submitOnChange: true,
            closeOnSubmit: false,
            tabs: [
                {
                    navSelector: ".sheet-tabs",
                    contentSelector: ".sheet-body",
                    initial: "main"
                }
            ]
        });
    }

    async getData(options = {}) {
        console.log("TTB | getData start", this.actor.name);

        const context = await super.getData(options);
        const system = this.actor.system ?? {};

        context.system = system;

        context.overview =
            calculateCharacterDerivedValues(
                system
            );

        context.characteristics =
            prepareCharacteristics(
                system.characteristics
            );

        const controllingUsers =
            game.users.filter(
                user =>
                    !user.isGM &&
                    this.actor.testUserPermission(
                        user,
                        "OWNER"
                    )
            );

        context.controlledBy =
            controllingUsers
                .map(user => user.name)
                .join(", ") ||
            "Unassigned";

        const skillRows = prepareSkillRows(
            system.skills,
            system.aspects
        );

        const skillGroups =
            groupSkillRows(skillRows);

        context.skillGroups = skillGroups;

        context.skillColumns =
            buildSkillColumns(skillGroups);

        context.rows = {
            attacks: rowData(system.attacks, 2, {}),
            skills: skillRows,
            talents: rowData(system.talents, 20, {}),
            equipment: rowData(system.equipment, 12, {}),
            destiny: rowData(system.destiny, 5, {})
        };

        console.log("TTB | getData done", context);

        return context;
    }

    async _setCurrentWounds(value) {
        const requestedValue =
            Number.parseInt(value, 10);

        if (!Number.isFinite(requestedValue)) {
            ui.notifications.warn(
                "Current Wounds must be a number."
            );
            return;
        }

        const maximumWounds =
            Number(
                this.actor.system.wounds?.max ??
                requestedValue
            );

        const nextValue =
            Math.min(
                requestedValue,
                maximumWounds
            );

        await this.actor.update({
            "system.wounds.value": nextValue
        });
    }

    async _onAdjustWounds(event) {
        event.preventDefault();

        const delta =
            Number.parseInt(
                event.currentTarget.dataset
                    .woundsDelta,
                10
            );

        if (!Number.isFinite(delta)) {
            return;
        }

        const currentValue =
            Number(
                this.actor.system.wounds?.value ??
                0
            );

        await this._setCurrentWounds(
            currentValue + delta
        );
    }

    async _onSetCurrentWounds(event) {
        const input =
            event.currentTarget;

        const enteredValue =
            String(input.value ?? "").trim();

        const currentValue =
            Number(
                this.actor.system.wounds?.value ??
                0
            );

        let nextValue;

        /*
         * +2 or -2 modifies the current value.
         */
        if (/^[+-]\d+$/.test(enteredValue)) {
            nextValue =
                currentValue +
                Number(enteredValue);
        }

        /*
         * =2 or =-2 explicitly sets the value.
         */
        else if (/^=[+-]?\d+$/.test(enteredValue)) {
            nextValue =
                Number(
                    enteredValue.slice(1)
                );
        }

        /*
         * A normal positive number sets the value.
         */
        else if (/^\d+$/.test(enteredValue)) {
            nextValue =
                Number(enteredValue);
        }

        else {
            ui.notifications.warn(
                "Enter a number, +healing, or -damage."
            );

            input.value =
                String(currentValue);

            return;
        }

        await this._setCurrentWounds(
            nextValue
        );
    }

    async _onCustomizeOverview(event) {
        event.preventDefault();
        event.stopPropagation();

        const modifierId =
            event.currentTarget.dataset
                .overviewModifier;

        const system =
            this.actor.system;

        const configurations = {
            defense: {
                label: "Defense",
                path:
                    "system.activeValues.defense.manualModifier",
                value:
                system.activeValues
                    ?.defense
                    ?.manualModifier
            },

            willpower: {
                label: "Willpower",
                path:
                    "system.activeValues.willpower.manualModifier",
                value:
                system.activeValues
                    ?.willpower
                    ?.manualModifier
            },

            initiative: {
                label: "Initiative",
                path:
                    "system.activeValues.initiative.manualModifier",
                value:
                system.activeValues
                    ?.initiative
                    ?.manualModifier
            },

            wounds: {
                label: "Maximum Wounds",
                path:
                    "system.wounds.manualMaximumModifier",
                value:
                system.wounds
                    ?.manualMaximumModifier
            },

            walk: {
                label: "Walk",
                path:
                    "system.movement.walk.manualModifier",
                value:
                system.movement
                    ?.walk
                    ?.manualModifier
            },

            charge: {
                label: "Charge",
                path:
                    "system.movement.charge.manualModifier",
                value:
                system.movement
                    ?.charge
                    ?.manualModifier
            },

            height: {
                label: "Height",
                path:
                    "system.movement.height.manualModifier",
                value:
                system.movement
                    ?.height
                    ?.manualModifier
            }
        };

        const configuration =
            configurations[modifierId];

        if (!configuration) {
            ui.notifications.error(
                `Unknown calculated value: ${modifierId}`
            );
            return;
        }

        const modifier =
            await openOverviewModifierDialog({
                label: configuration.label,
                value: configuration.value
            });

        if (
            modifier === null ||
            modifier === undefined
        ) {
            return;
        }

        await this.actor.update({
            [configuration.path]: modifier
        });
    }

    async _onAddCharacteristic(event) {
        event.preventDefault();
        event.stopPropagation();

        const characteristic =
            await openAddCharacteristicDialog();

        if (!characteristic) {
            return;
        }

        const characteristics =
            prepareCharacteristics(
                this.actor.system.characteristics
            );

        const alreadyExists =
            characteristics.some(
                existing =>
                    existing.toLocaleLowerCase() ===
                    characteristic.toLocaleLowerCase()
            );

        if (alreadyExists) {
            ui.notifications.warn(
                `${characteristic} is already present.`
            );
            return;
        }

        await this.actor.update({
            "system.characteristics": [
                ...characteristics,
                characteristic
            ]
        });
    }

    async _onRemoveCharacteristic(event) {
        event.preventDefault();
        event.stopPropagation();

        const index =
            Number.parseInt(
                event.currentTarget.dataset
                    .characteristicIndex,
                10
            );

        const characteristics =
            prepareCharacteristics(
                this.actor.system.characteristics
            );

        if (
            !Number.isInteger(index) ||
            index < 0 ||
            index >= characteristics.length
        ) {
            ui.notifications.error(
                "Characteristic could not be found."
            );
            return;
        }

        characteristics.splice(index, 1);

        await this.actor.update({
            "system.characteristics":
            characteristics
        });
    }

    async _onCustomizeSkill(event) {
        event.preventDefault();
        event.stopPropagation();

        const skillId =
            event.currentTarget.dataset.skillId;

        const skillIndex =
            this.actor.system.skills.findIndex(
                candidate =>
                    candidate.id === skillId
            );

        if (skillIndex < 0) {
            ui.notifications.error(
                `Skill could not be found: ${skillId}`
            );
            return;
        }

        const skill =
            this.actor.system.skills[skillIndex];

        const customization =
            await openSkillCustomizationDialog({
                skill
            });

        if (!customization) {
            return;
        }

        const skills =
            foundry.utils.deepClone(
                this.actor.toObject().system.skills
            );

        skills[skillIndex] = {
            ...skills[skillIndex],
            ...customization
        };

        await this.actor.update({
            "system.skills": skills
        });

        ui.notifications.info(
            `${skill.name} updated.`
        );
    }

    async _onSkillTest(event) {
        event.preventDefault();

        const skillId =
            event.currentTarget.dataset.skillId;

        const skill =
            this.actor.system.skills.find(
                candidate =>
                    candidate.id === skillId
            );

        if (!skill) {
            ui.notifications.error(
                `Skill could not be found: ${skillId}`
            );
            return;
        }

        const aspectValue =
            Number(
                this.actor.system.aspects?.[
                    skill.aspect
                    ] ?? 0
            );

        const baseActingValue =
            Number(skill.rating ?? 0) +
            aspectValue;

        const persistentModifier =
            prepareSkillModifierBreakdown(
                skill
            ).total;

        const displayedActingValue =
            baseActingValue +
            persistentModifier;

        const inherentFlipModifier =
            Number(
                skill.inherentFlipModifier ?? 0
            );

        const aspectLabel = ASPECT_LABELS[skill.aspect] ?? skill.aspect;

        return this._openCharacterTest({
            source: { type: "skill", id: skill.id, label: skill.name },
            baseActingValue,
            persistentModifier,
            actingValueTooltip:
                `Rank ${skill.rating} + ${aspectLabel} ${aspectValue}` +
                ` | Misc: ${formatModifier(persistentModifier)}`,
            inherentSuits: skill.inherentSuits ?? [],
            inherentFlipModifier
        });
    }

    async _onDerivedTest(event) {
        event.preventDefault();

        const id = event.currentTarget.dataset.derivedId;
        if (id !== "defense" && id !== "willpower") return;

        const label = id === "defense" ? "Defense" : "Willpower";
        const derived = calculateCharacterDerivedValues(this.actor.system)[id];

        return this._openCharacterTest({
            source: { type: "derived", id, label },
            baseActingValue: derived.base,
            persistentModifier: derived.manualModifier,
            actingValueTooltip: derived.tooltip,
            inherentSuits: derived.suits
        });
    }

    async _openCharacterTest({
                                 source,
                                 baseActingValue,
                                 persistentModifier,
                                 actingValueTooltip,
                                 inherentSuits,
                                 inherentFlipModifier = 0
                             }) {
        const testOptions = await openSkillTestDialog({
            label: source.label,
            actingValue: baseActingValue + persistentModifier,
            actingValueTooltip,
            inherentFlipModifier
        });

        if (!testOptions) {
            return;
        }

        const situationalFlipModifier =
            testOptions.situationalFlipModifier;

        const finalFlipModifier =
            inherentFlipModifier +
            situationalFlipModifier;

        /*
         * A negative flip normally prevents cheating.
         * The dialog may explicitly override this only
         * when the negative modifier is situational.
         */
        const cheatingAllowed =
            finalFlipModifier >= 0 ||
            (
                situationalFlipModifier < 0 &&
                testOptions
                    .allowCheatingOnNegativeFlip === true
            );

        await game.throughTheBreach
            .requestAndOpenActiveConflict({
                actorUuid: this.actor.uuid,

                source,

                actingValue:
                    baseActingValue,

                actingValueModifier:
                    persistentModifier +
                    Number(
                        testOptions.actingValueModifier ?? 0
                    ),

                tn:
                testOptions.tn,

                inherentSuits,

                situationalSuits:
                testOptions.situationalSuits,

                tnSuits:
                testOptions.tnSuits,

                inherentFlipModifier,

                situationalFlipModifier,

                selectionOverrides: {
                    cheat: {
                        allowed:
                        cheatingAllowed
                    }
                }
            });
    }

    activateListeners(html) {
        super.activateListeners(html);

        const root = html[0] ?? html;

        root.querySelectorAll('[data-action="test-derived"]').forEach(button => {
            button.addEventListener("click", event => this._onDerivedTest(event));
        });

        root
            .querySelectorAll(
                '[data-action="test-skill"]'
            )
            .forEach((button) => {
                button.addEventListener(
                    "click",
                    (event) =>
                        this._onSkillTest(event)
                );
            });

        root
            .querySelectorAll(
                '[data-action="customize-skill"]'
            )
            .forEach((button) => {
                button.addEventListener(
                    "click",
                    (event) =>
                        this._onCustomizeSkill(event)
                );
            });

        root
            .querySelectorAll(
                "[data-overview-modifier]"
            )
            .forEach((button) => {
                button.addEventListener(
                    "click",
                    event =>
                        this._onCustomizeOverview(event)
                );
            });

        root
            .querySelectorAll(
                "[data-wounds-delta]"
            )
            .forEach((button) => {
                button.addEventListener(
                    "click",
                    event =>
                        this._onAdjustWounds(event)
                );
            });

        root
            .querySelectorAll(
                "[data-wounds-current]"
            )
            .forEach((input) => {
                input.addEventListener(
                    "focus",
                    event =>
                        event.currentTarget.select()
                );

                input.addEventListener(
                    "change",
                    event =>
                        this._onSetCurrentWounds(event)
                );

                input.addEventListener(
                    "keydown",
                    event => {
                        if (event.key !== "Enter") {
                            return;
                        }

                        event.preventDefault();
                        event.currentTarget.blur();
                    }
                );
            });

        this.collapsedSkillCategories ??=
            new Set();

        this.rankedOnlySkillCategories ??=
            new Set();

        /*
         * Restore and remember collapsed categories.
         */
        root
            .querySelectorAll(
                "details[data-skill-category]"
            )
            .forEach((details) => {
                const category =
                    details.dataset.skillCategory;

                details.open =
                    !this.collapsedSkillCategories
                        .has(category);

                details.addEventListener(
                    "toggle",
                    () => {
                        if (details.open) {
                            this.collapsedSkillCategories
                                .delete(category);
                        } else {
                            this.collapsedSkillCategories
                                .add(category);
                        }
                    }
                );
            });

        root
            .querySelector(
                '[data-action="add-characteristic"]'
            )
            ?.addEventListener(
                "click",
                event =>
                    this._onAddCharacteristic(event)
            );

        root
            .querySelectorAll(
                '[data-action="remove-characteristic"]'
            )
            .forEach((button) => {
                button.addEventListener(
                    "click",
                    event =>
                        this._onRemoveCharacteristic(event)
                );
            });

        /*
         * Apply one category's Ranked-only filter.
         */
        const applyCategoryFilter = (
            category
        ) => {
            const rankedOnly =
                this.rankedOnlySkillCategories
                    .has(category);

            root
                .querySelectorAll(
                    "tr[data-skill-category-row]"
                )
                .forEach((row) => {
                    if (
                        row.dataset
                            .skillCategoryRow !==
                        category
                    ) {
                        return;
                    }

                    row.hidden =
                        rankedOnly &&
                        Number(
                            row.dataset.skillRating
                        ) === 0;
                });

            const button =
                root.querySelector(
                    `[data-skill-category-filter="${category}"]`
                );

            if (!button) return;

            button.setAttribute(
                "aria-checked",
                String(rankedOnly)
            );

            button.title = rankedOnly
                ? "Show all Skills in this category"
                : "Hide Rank 0 Skills in this category";

            const icon =
                button.querySelector("i");

            icon?.classList.toggle(
                "fa-square",
                !rankedOnly
            );

            icon?.classList.toggle(
                "fa-square-check",
                rankedOnly
            );
        };

        /*
         * Category-specific Ranked-only controls.
         */
        root
            .querySelectorAll(
                "[data-skill-category-filter]"
            )
            .forEach((button) => {
                const category =
                    button.dataset
                        .skillCategoryFilter;

                button.addEventListener(
                    "click",
                    (event) => {
                        /*
                         * Do not let this click also
                         * collapse the <details>.
                         */
                        event.preventDefault();
                        event.stopPropagation();

                        if (
                            this.rankedOnlySkillCategories
                                .has(category)
                        ) {
                            this.rankedOnlySkillCategories
                                .delete(category);
                        } else {
                            this.rankedOnlySkillCategories
                                .add(category);
                        }

                        applyCategoryFilter(
                            category
                        );
                    }
                );

                applyCategoryFilter(category);
            });
    }

    setPosition(position = {}) {
        const result = super.setPosition(position);
        console.log("TTB | setPosition", this.position);
        return result;
    }
}