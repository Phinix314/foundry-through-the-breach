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
            editPortrait: TTBNpcSheet._onEditPortrait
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

    async _prepareContext(options) {
        const context =
            await super._prepareContext(options);

        context.actor = this.actor;
        context.system = this.actor.system;

        return context;
    }
}