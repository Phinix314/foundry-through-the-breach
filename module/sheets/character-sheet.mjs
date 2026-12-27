import {
    TTB_SKILL_CATEGORIES,
    getSkillAspects
} from "../data/skill-catalog.mjs";

import {
    calculateCharacterDerivedValues,
    attackRow
} from "../data/character-data.mjs";

import {
    openSkillTestDialog
} from "../ui/skill-test-dialog.mjs";

import {
    openOverviewModifierDialog,
    openAddCharacteristicDialog
} from "../ui/overview-customization-dialog.mjs";

import {
    openSkillCustomizationDialog,
    renderSkillTriggerList,
    bindTriggerEditor
} from "../ui/skill-customization-dialog.mjs";

import {
    requestDamageFlip
} from "../ui/damage-flip-dialog.mjs";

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

const DAMAGE_TIERS = [
    { key: "weak", label: "Weak" },
    { key: "moderate", label: "Moderate" },
    { key: "severe", label: "Severe" }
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

function prepareMagicalSkillRows(skillRows, aspects) {
    return skillRows
        .filter(row => row.data.category === "magical")
        .map(row => {
            const skill = row.data;

            const actingValues = getSkillAspects(skill.id)
                .map(aspect => {
                    const aspectValue =
                        Number(aspects?.[aspect] ?? 0);

                    const aspectLabel =
                        ASPECT_LABELS[aspect] ?? aspect;

                    const av =
                        skill.rating +
                        aspectValue +
                        skill.miscModifier;

                    return {
                        aspect,
                        aspectLabel,
                        aspectValue,
                        av,
                        tooltip:
                            `Rank ${skill.rating} + ` +
                            `${aspectLabel} ${aspectValue} + ` +
                            `Misc ${skill.miscModifierLabel} = AV ${av}`
                    };
                });

            return {
                ...row,
                actingValues
            };
        });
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

        context.magicalSkills =
            prepareMagicalSkillRows(
                skillRows,
                system.aspects
            );

        context.rows = {
            attacks: rowData(
                system.attacks,
                system.attacks.length
            ).map(row => {
                const linkedSkill = skillRows.find(
                    skill => skill.data.id === row.data.skillId
                );

                const damageTiers = DAMAGE_TIERS.map(({ key, label }) => ({
                    key,
                    label,
                    value: row.data.damageTrack?.[key] ?? null
                }));

                return {
                    ...row,
                    damageTiers,
                    damageLabel: damageTiers.some(tier => tier.value !== null)
                        ? damageTiers.map(tier => tier.value ?? "—").join("/")
                        : "",
                    displayTriggers: [
                        ...(Array.isArray(linkedSkill?.data.triggers)
                            ? linkedSkill.data.triggers
                            : []),

                        ...(Array.isArray(row.data.triggers)
                            ? row.data.triggers
                            : [])
                    ].filter(trigger =>
                        trigger?.name?.trim() &&
                        trigger.requiredSuits?.length
                    ),
                    linkedSkillName: linkedSkill?.data.name ?? "—",
                    linkedAV: linkedSkill?.data.av ?? "—",

                    resistLabel: row.data.resist === "willpower"
                        ? "Willpower"
                        : !row.data.resist || row.data.resist === "defense"
                            ? "Defense"
                            : row.data.resist,
                    skillOptions: skillRows.map(({ data }) => ({
                        id: data.id,
                        name: data.name,
                        selected: data.id === row.data.skillId
                    }))
                };
            }),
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

        const attackIndex = event.currentTarget.dataset.attackIndex;
        const isAttack = attackIndex !== undefined;

        const attack = isAttack
            ? this.actor.system.attacks[Number(attackIndex)]
            : null;

        if (isAttack && !attack) {
            ui.notifications.error("The selected attack could not be found.");
            return;
        }

        const skillId = isAttack
            ? attack.skillId
            : event.currentTarget.dataset.skillId;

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

        const requestedAspect =
            event.currentTarget.dataset.aspect;

        const aspect =
            !isAttack &&
            skill.category === "magical" &&
            getSkillAspects(skill.id).includes(requestedAspect)
                ? requestedAspect
                : skill.aspect;

        const aspectValue =
            Number(
                this.actor.system.aspects?.[aspect] ?? 0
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

        const aspectLabel =
            ASPECT_LABELS[aspect] ?? aspect;

        return this._openCharacterTest({
            source: {
                type: isAttack ? "attack" : "skill",
                id: isAttack ? String(attackIndex) : skill.id,
                label: isAttack
                    ? attack.name?.trim() || skill.name
                    : skill.name
            },
            baseActingValue,
            persistentModifier,
            actingValueTooltip:
                `Rank ${skill.rating} + ${aspectLabel} ${aspectValue}` +
                ` | Misc: ${formatModifier(persistentModifier)}`,
            inherentSuits: skill.inherentSuits ?? [],
            inherentFlipModifier
        });
    }

    async flipInitiativeForCombatant(entry) {
        const encounter = entry?.parent;
        const token = entry?.token;
        const actor = token?.actor;

        if (!encounter || encounter.id !== game.combats.active?.id) {
            ui.notifications.warn("Activate this encounter before flipping Initiative.");
            return false;
        }

        if (!token || !actor || token.parent?.id !== canvas.scene?.id) {
            ui.notifications.warn("Open the combatant’s scene before flipping Initiative.");
            return false;
        }

        if (!game.user.isGM && (
            !actor.isOwner || !entry.visible || token.hidden || token.isSecret
        )) {
            ui.notifications.warn("You cannot flip Initiative for this combatant.");
            return false;
        }

        const initiative = calculateCharacterDerivedValues(actor.system).initiative;

        const picker = await this._openCharacterTest({
            actorUuid: actor.uuid,
            source: {
                type: "initiative",
                id: entry.uuid,
                label: `Initiative: ${token.name}`
            },
            baseActingValue: initiative.base,
            persistentModifier: initiative.manualModifier,
            actingValueTooltip: initiative.tooltip,
            inherentSuits: initiative.suits
        });

        return picker ? Boolean(await picker.finished) : false;
    }

    async _onDerivedTest(event) {
        event.preventDefault();

        const id = event.currentTarget.dataset.derivedId;
        if (id === "initiative") {
            const combat = game.combats.active;

            if (!combat) {
                ui.notifications.warn(
                    "No active encounter. Ask the GM to create or activate one before testing Initiative."
                );
                return;
            }

            const scene = canvas.scene;
            if (!scene || (combat.scene && combat.scene.id !== scene.id)) {
                ui.notifications.warn("Open the encounter’s scene to choose Initiative tokens.");
                return;
            }

            const tokens = scene.tokens.filter(token =>
                token.actorId === this.actor.id &&
                (game.user.isGM || (
                    token.actor?.isOwner && !token.hidden && !token.isSecret
                ))
            );

            const choices = [];
            for (const token of tokens) {
                const entries = combat.getCombatantsByToken(token)
                    .filter(entry => entry.token?.uuid === token.uuid);

                // Don't reveal a hidden tracker entry or offer to add it twice.
                if (entries.length && !entries.some(entry => entry.visible)) continue;

                const hasInitiative = entries.some(entry => entry.initiative != null);
                const status = hasInitiative ? "Initiative already set"
                    : entries.length ? "In encounter" : "Not in encounter";

                choices.push({ token, status, hasInitiative });
            }

            if (!choices.length) {
                ui.notifications.warn(`No eligible tokens for ${this.actor.name} on this scene.`);
                return;
            }

            let selected = choices;

            // A single fresh token needs no picker. An existing Initiative does:
            // overwriting it should always be an explicit choice.
            if (choices.length > 1) {
                const content = document.createElement("div");
                const list = document.createElement("fieldset");
                const legend = document.createElement("legend");
                legend.textContent = "Which tokens should flip Initiative?";
                list.append(legend);
                content.append(list);
                const addCheckbox = (name, text) => {
                    const row = document.createElement("label");
                    row.style.cssText = "display:flex;align-items:center;gap:8px;padding:4px";

                    const box = document.createElement("input");
                    box.type = "checkbox";
                    box.name = name;
                    row.append(box, text);
                    list.append(row);
                    return box;
                };

                const selectAllRow = addCheckbox("selectAllTokens", "Select all").parentElement;
                selectAllRow.style.paddingBottom = "8px";
                selectAllRow.style.marginBottom = "4px";
                selectAllRow.style.borderBottom = "1px solid currentColor";

                for (const { token, status, hasInitiative } of choices) {
                    const box = addCheckbox("initiativeToken", `${token.name} — ${status}`);
                    box.value = token.id;
                    box.defaultChecked = !hasInitiative && token.uuid === this.actor.token?.uuid;
                }

                const ids = await foundry.applications.api.DialogV2.wait({
                    window: { title: "Choose Initiative Tokens" },
                    content,
                    rejectClose: false,

                    render: (_event, dialog) => {
                        const root = dialog.element;
                        const all = root.querySelector('[name="selectAllTokens"]');
                        const boxes = [...root.querySelectorAll('[name="initiativeToken"]')];
                        const confirm = root.querySelector('button[data-action="selected"]');

                        const sync = () => {
                            const count = boxes.filter(box => box.checked).length;
                            all.checked = count === boxes.length;
                            all.indeterminate = count > 0 && count < boxes.length;
                            if (confirm) confirm.disabled = count === 0;
                        };

                        all.onchange = () => {
                            for (const box of boxes) box.checked = all.checked;
                            sync();
                        };

                        for (const box of boxes) box.onchange = sync;
                        sync();
                    },

                    buttons: [
                        {
                            action: "selected",
                            label: "Use selected",
                            default: true,
                            callback: (_event, button) => Array.from(
                                button.form.querySelectorAll('[name="initiativeToken"]:checked'),
                                box => box.value
                            )
                        },
                        {
                            action: "cancel",
                            label: "Cancel",
                            callback: () => null
                        }
                    ]
                });

                if (!Array.isArray(ids)) return; // Closed without confirming.
                selected = choices.filter(({ token }) => ids.includes(token.id));
                if (!selected.length) {
                    ui.notifications.warn("No tokens selected. Initiative was not changed.");
                    return;
                }
            }

            // The encounter may have changed while the picker was open.
            const encounter = game.combats.active;
            if (!encounter || encounter.id !== combat.id || canvas.scene?.id !== scene.id) {
                ui.notifications.warn("The encounter or scene changed. Open Initiative again.");
                return;
            }

            const isInEncounter = token =>
                encounter.getCombatantsByToken(token).some(
                    entry => entry.token?.uuid === token.uuid
                );

            const missing = [];

            for (const choice of selected) {
                const token = scene.tokens.get(choice.token.id);

                if (!token || token.actorId !== this.actor.id ||
                    (!game.user.isGM && (!token.actor?.isOwner || token.hidden || token.isSecret))) {
                    ui.notifications.warn("A selected token is no longer available. Open Initiative again.");
                    return;
                }

                if (!isInEncounter(token)) missing.push(token);
            }

            try {
                if (missing.length) {
                    await CONFIG.Token.documentClass.createCombatants(missing, {
                        combat: encounter
                    });
                }

                for (const { token: choice } of selected) {
                    if (game.combats.active?.id !== encounter.id) {
                        ui.notifications.warn("The active encounter changed. Initiative stopped.");
                        return;
                    }

                    const token = scene.tokens.get(choice.id);
                    const actor = token?.actor;
                    const entries = token
                        ? encounter.getCombatantsByToken(token).filter(
                            entry => entry.token?.uuid === token.uuid
                        )
                        : [];

                    if (!actor || entries.length !== 1) {
                        ui.notifications.warn(
                            `Could not identify one tracker entry for ${choice.name}. Initiative stopped.`
                        );
                        return;
                    }

                    if (!(await this.flipInitiativeForCombatant(entries[0]))) return;
                }
            } catch (error) {
                console.error("through-the-breach | Initiative failed", error);
                ui.notifications.error(error.message);
            }
            return;
        }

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
                                 actorUuid = this.actor.uuid,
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

        return game.throughTheBreach
            .requestAndOpenActiveConflict({
                actorUuid,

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

        root.querySelector("[data-add-attack]")
            ?.addEventListener("click", async event => {
                event.preventDefault();

                await this._addAttack();
            });

        for (const button of root.querySelectorAll(
            "[data-remove-attack]"
        )) {
            button.addEventListener("click", async event => {
                event.preventDefault();
                event.stopPropagation();

                await this._removeAttack(
                    Number(button.dataset.removeAttack)
                );
            });
        }

        for (const button of root.querySelectorAll(
            "[data-damage-flip]"
        )) {
            button.addEventListener("click", async event => {
                event.preventDefault();
                event.stopPropagation();

                if (!this.isEditable) return;

                try {
                    await requestDamageFlip({
                        actorUuid: this.actor.uuid,
                        attackId: button.dataset.damageFlip
                    });
                } catch (error) {
                    console.error(
                        "through-the-breach | Damage flip failed",
                        error
                    );

                    ui.notifications.error(error.message);
                }
            });
        }

        for (const gear of root.querySelectorAll("[data-attack-settings]")) {
            gear.addEventListener("click", async () => {
                if (!this.isEditable) return;

                const index = Number(gear.dataset.attackSettings);
                const template = gear.closest(".attack-block")
                    .querySelector("template[data-attack-editor]");

                try {
                    await this._editAttack(index, template);
                } catch (error) {
                    console.error("through-the-breach | Attack edit failed", error);
                    ui.notifications.error(error.message);
                }
            });
        }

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

    async _addAttack() {
        if (!this.isEditable) return;

        const attacks =
            this.actor.toObject().system.attacks;

        attacks.push(attackRow());

        await this.actor.update({
            "system.attacks": attacks
        });
    }

    async _removeAttack(index) {
        if (!this.isEditable) return;

        const attacks =
            this.actor.toObject().system.attacks;

        const attack = attacks[index];

        if (!attack) return;

        const name =
            attack.name?.trim() || "Unnamed Attack";

        const confirmed =
            await foundry.applications.api.DialogV2.confirm({
                window: {
                    title: "Remove Attack"
                },

                content: `
                <p>
                    Remove
                    <strong>
                        ${foundry.utils.escapeHTML(name)}
                    </strong>
                    from this character?
                </p>
            `,

                rejectClose: false,
                defaultYes: false
            });

        if (!confirmed) return;

        const currentAttacks =
            this.actor.toObject().system.attacks;

        if (
            JSON.stringify(currentAttacks[index]) !==
            JSON.stringify(attack)
        ) {
            ui.notifications.warn(
                "The attack changed. Please try again."
            );

            return;
        }

        currentAttacks.splice(index, 1);

        await this.actor.update({
            "system.attacks": currentAttacks
        });
    }

    async _editAttack(index, template) {
        const original = this.actor.toObject().system.attacks[index];
        if (!original || !template) return;

        const originalTriggers = Array.isArray(original.triggers) ? original.triggers : [];
        const attackTriggers = foundry.utils.deepClone(originalTriggers);

        const content = document.createElement("div");
        const fieldsContainer = document.createElement("div");

        fieldsContainer.className = "ttb-attack-dialog";
        fieldsContainer.append(template.content.cloneNode(true));
        content.append(fieldsContainer);

        const values = await foundry.applications.api.DialogV2.wait({
            window: { title: "Edit Attack" },
            position: { width: 480 },
            content,
            modal: true,
            rejectClose: false,
            render: (_event, dialog) => {
                const root = dialog.element;
                bindTriggerEditor(
                    root.querySelector("[data-attack-trigger-editor]"),
                    attackTriggers
                );

                const picker = root.querySelector(`select[name="system.attacks.${index}.skillId"]`);
                const heading = root.querySelector("[data-inherited-trigger-heading]");
                const list = root.querySelector("[data-inherited-trigger-list]");

                const refresh = () => {
                    const skill = this.actor.system.skills.find(s => s.id === picker.value);

                    heading.textContent = skill ? `From ${skill.name}` : "From linked skill";

                    if (!skill) {
                        list.textContent = "Select a skill to see its triggers.";
                    } else if (!skill.triggers?.length) {
                        list.textContent = `${skill.name} has no triggers.`;
                    } else {
                        list.innerHTML = renderSkillTriggerList(skill.triggers, { editable: false });
                    }
                };

                picker.onchange = refresh;
                refresh();
            },
            buttons: [
                {
                    action: "save",
                    label: "Save",
                    default: true,
                    callback: (_event, button) => new FormData(button.form)
                },
                {
                    action: "cancel",
                    label: "Cancel",
                    callback: () => null
                }
            ]
        });

        if (!(values instanceof FormData)) return;

        const resistKey = `system.attacks.${index}.resist`;

        if (values.get(resistKey) === "other") {
            const customResist = String(values.get("customResist") ?? "").trim();

            if (!customResist) {
                ui.notifications.warn("No changes saved: enter a custom resist.");
                return;
            }

            values.set(resistKey, customResist);
        }

        const changes = {};
        const fields = [
            "name", "skillId", "attackType", "range", "special",
            "capacity", "reload", "resist"
        ];

        for (const field of fields) {
            const value = values.get(`system.attacks.${index}.${field}`);
            if (typeof value === "string" && value !== (original[field] ?? "")) {
                changes[field] = value;
            }
        }

        const damageTrack = {};

        for (const { key, label } of DAMAGE_TIERS) {
            const raw = values.get(`system.attacks.${index}.damageTrack.${key}`);
            if (typeof raw !== "string") {
                ui.notifications.error(`Missing ${label} damage field. No changes saved.`);
                return;
            }

            const value = raw.trim() === "" ? null : Number(raw);

            if (value !== null && (!Number.isSafeInteger(value) || value < 0)) {
                ui.notifications.warn(`${label} damage must be a non-negative whole number.`);
                return;
            }

            damageTrack[key] = value;
        }

        if (DAMAGE_TIERS.some(({ key }) =>
            damageTrack[key] !== (original.damageTrack?.[key] ?? null)
        )) {
            changes.damageTrack = damageTrack;
        }

        if (JSON.stringify(attackTriggers) !== JSON.stringify(originalTriggers)) {
            changes.triggers = attackTriggers;
        }

        if (!Object.keys(changes).length) return;

        const attacks = this.actor.toObject().system.attacks;
        if (!attacks[index]) return;

        Object.assign(attacks[index], changes);
        console.log("TTB | triggers sent:", JSON.stringify(attacks[index].triggers));
        await this.actor.update({ "system.attacks": attacks });
        console.log("TTB | triggers stored:", JSON.stringify(
            this.actor.toObject().system.attacks[index]?.triggers
        ));
    }

    setPosition(position = {}) {
        const result = super.setPosition(position);
        console.log("TTB | setPosition", this.position);
        return result;
    }
}