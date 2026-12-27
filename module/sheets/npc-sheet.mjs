const {
    HandlebarsApplicationMixin
} = foundry.applications.api;

const {
    ActorSheetV2
} = foundry.applications.sheets;

export class TTBNpcSheet
    extends HandlebarsApplicationMixin(ActorSheetV2) {

    static DEFAULT_OPTIONS = {
        classes: [
            "through-the-breach",
            "ttb-npc-sheet"
        ],

        tag: "form",
        actions: {
            editPortrait: TTBNpcSheet._onEditPortrait,
            adjustWounds: TTBNpcSheet._onAdjustWounds,
            setInitiative: TTBNpcSheet._onSetInitiative
        },

        position: {
            width: 500,
            height: 420
        },

        window: {
            resizable: true
        },

        form: {
            submitOnChange: true,
            closeOnSubmit: false
        }
    };

    static PARTS = {
        main: {
            template:
                "systems/through-the-breach/templates/actor/npc-sheet.hbs"
        }
    };

    static async _onEditPortrait(event, target) {
        if (!this.isEditable) return;

        const picker =
            new foundry.applications.apps.FilePicker({
                type: "image",
                current: this.actor.img,

                callback: async path => {
                    if (!path) return;

                    await this.actor.update({
                        img: path
                    });
                }
            });

        await picker.browse();
    }

    static async _onSetInitiative() {
        if (!game.user.isGM) {
            ui.notifications.warn(
                "Only the GM can add NPCs to combat."
            );
            return;
        }

        const combat = game.combat;

        if (!combat) {
            ui.notifications.warn(
                "There is no active combat encounter."
            );
            return;
        }

        const token = this.actor.token;

        if (!token) {
            ui.notifications.warn(
                "Open the NPC sheet from a placed token."
            );
            return;
        }

        if (
            combat.scene &&
            combat.scene.id !== token.parent.id
        ) {
            ui.notifications.warn(
                "The active encounter belongs to another scene."
            );
            return;
        }

        try {
            const initiative =
                this.actor.system.activeValues.initiative.value;

            const existing =
                combat.getCombatantsByToken(token);

            if (existing.length > 1) {
                ui.notifications.warn(
                    "Multiple combatants exist for this token."
                );
                return;
            }

            if (existing.length === 1) {
                await combat.setInitiative(
                    existing[0].id,
                    initiative
                );
            } else {
                await combat.createEmbeddedDocuments(
                    "Combatant",
                    [{
                        tokenId: token.id,
                        actorId: token.actorId,
                        sceneId: token.parent.id,
                        hidden: token.hidden,
                        initiative
                    }]
                );
            }

            ui.notifications.info(
                `${token.name}: Initiative ${initiative}`
            );

        } catch (error) {
            console.error(
                "through-the-breach | NPC Initiative failed",
                error
            );

            ui.notifications.error(error.message);
        }
    }

    async _prepareContext(options) {
        const context =
            await super._prepareContext(options);

        context.actor = this.actor;
        context.system = this.actor.system;

        const wounds = this.actor.system.wounds;

        const negative = wounds.value < 0;

        const displayMaximum =
            negative
                ? 21
                : Math.max(wounds.max, 1);

        context.woundBar = {
            negative,

            percentage: Math.min(
                100,
                Math.abs(wounds.value) /
                displayMaximum * 100
            )
        };

        return context;
    }

    static async _onAdjustWounds(event, target) {
        if (!this.isEditable) return;

        const delta = Number(target.dataset.delta);

        if (![1, -1].includes(delta)) return;

        await this.actor.modifyTokenAttribute(
            "wounds",
            delta,
            true,
            true
        );
    }

    async _onChangeForm(formConfig, event) {
        const input = event.target;

        if (!input.matches?.("[data-current-wounds]")) {
            return super._onChangeForm(formConfig, event);
        }

        if (!this.isEditable) return;

        const raw = input.value.trim();

        if (!/^(?:[+-]?\d+|=[+-]?\d+)$/.test(raw)) {
            ui.notifications.warn("Invalid wound value.");

            input.value = this.actor.system.wounds.value;
            return;
        }

        const isDelta =
            raw.startsWith("+") ||
            raw.startsWith("-");

        const value = Number(raw.replace(/^=/, ""));

        if (!Number.isSafeInteger(value)) {
            input.value = this.actor.system.wounds.value;
            return;
        }

        await this.actor.modifyTokenAttribute(
            "wounds",
            value,
            isDelta,
            true
        );

        input.value = this.actor.system.wounds.value;
    }


}