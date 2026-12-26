import {
    getActiveConflictSelectionPresentation,
    calculateDamageResult
} from "../cards/active-conflict.mjs";

import {
    requestActiveConflict,
    confirmActiveConflictSelection,
    confirmActiveConflictTrigger
} from "../cards/conflict-socket.mjs";



const {
    ApplicationV2,
    HandlebarsApplicationMixin,
    DialogV2
} = foundry.applications.api;

let selectionWindow = null;

async function chooseRedJokerSuit() {
    const suit = await DialogV2.wait({
        window: {
            title: "Choose Red Joker Suit"
        },
        position: {
            width: 560
        },
        content: `
            <p>
                Choose the suit contributed by the Red Joker.
            </p>
        `,
        buttons: [
            {
                action: "rams",
                label: "♥ Rams"
            },
            {
                action: "crows",
                label: "♠ Crows"
            },
            {
                action: "tomes",
                label: "♣ Tomes"
            },
            {
                action: "masks",
                label: "♦ Masks"
            },
            {
                action: "cancel",
                label: "Cancel"
            }
        ],
        rejectClose: false,
        modal: true
    });

    return [
        "rams",
        "crows",
        "tomes",
        "masks"
    ].includes(suit)
        ? suit
        : null;
}

function renderTriggerSuitSymbols(
    suits = []
) {
    const labels = {
        rams: "Rams",
        crows: "Crows",
        tomes: "Tomes",
        masks: "Masks"
    };

    return Array.from(suits ?? [])
        .filter((suit) =>
            Object.hasOwn(labels, suit)
        )
        .map((suit) => `
            <span
                class="
                    ttb-conflict-suit
                    ttb-conflict-suit--${suit}
                "
                data-tooltip="${labels[suit]}"
                aria-label="${labels[suit]}"
            ></span>
        `)
        .join("");
}

async function chooseActiveConflictTrigger(
    triggers = []
) {
    const available =
        Array.from(triggers ?? []);

    if (available.length === 0) {
        return null;
    }

    const triggerRows = available
        .map((trigger) => `
            <label class="ttb-trigger-choice">
                <input
                    type="radio"
                    name="triggerId"
                    value="${foundry.utils.escapeHTML(
            trigger.id
        )}"
                >

                <span class="ttb-trigger-choice__content">
                    <span class="ttb-trigger-choice__heading">
                        <span class="ttb-trigger-choice__suits">
                            ${renderTriggerSuitSymbols(
            trigger.requiredSuits
        )}
                        </span>

                        <strong>
                            ${foundry.utils.escapeHTML(
            trigger.name
        )}
                        </strong>
                    </span>

                    ${
            trigger.description
                ? `
                                <span class="ttb-trigger-choice__description">
                                    ${foundry.utils.escapeHTML(
                    trigger.description
                )}
                                </span>
                            `
                : ""
        }
                </span>
            </label>
        `)
        .join("");

    const triggerId =
        await DialogV2.input({
            window: {
                title: "Declare Trigger"
            },

            position: {
                width: 520
            },

            content: `
                <div class="ttb-trigger-choice-dialog">
                    <p>
                        You may declare one available trigger.
                    </p>

                    <div class="ttb-trigger-choice-list">
                        <label class="ttb-trigger-choice">
                            <input
                                type="radio"
                                name="triggerId"
                                value=""
                                checked
                            >

                            <span class="ttb-trigger-choice__content">
                                <strong>No Trigger</strong>

                                <span class="ttb-trigger-choice__description">
                                    Resolve without declaring a trigger.
                                </span>
                            </span>
                        </label>

                        ${triggerRows}
                    </div>
                </div>
            `,

            ok: {
                label: "Resolve Conflict",
                icon: "fas fa-check",

                callback: (_event, button) => {
                    return button.form
                        .elements
                        .triggerId
                        .value;
                }
            },

            rejectClose: false,
            modal: true
        });

    return triggerId || null;
}

async function showConflictRequestError(
    error
) {
    const titles = {
        NO_ACTIVE_GM:
            "No GM Available",

        GM_TIMEOUT:
            "GM Not Responding",

        CONFLICT_BUSY:
            "Fate Deck In Use",

        MANUAL_CONFLICT_PENDING:
            "Manual Flip Pending",

        ACTOR_NOT_OWNED:
            "Character Not Available"
    };

    const title =
        titles[error.code] ??
        "Conflict Could Not Start";

    const escapedMessage =
        foundry.utils.escapeHTML(
            error.message
        );

    const busyExplanation =
        error.code === "CONFLICT_BUSY"
            ? `
                <p>
                    <small>
                        This request was not queued.
                        Try again after the current result
                        appears in chat.
                    </small>
                </p>
            `
            : "";

    await DialogV2.wait({
        window: {
            title
        },

        position: {
            width: 480
        },

        content: `
            <p>${escapedMessage}</p>
            ${busyExplanation}
        `,

        buttons: [
            {
                action: "close",
                label: "Close"
            }
        ],

        rejectClose: false,
        modal: true
    });
}

export class TTBActiveConflictSelection
    extends HandlebarsApplicationMixin(ApplicationV2) {

    static DEFAULT_OPTIONS = {
        id: "ttb-active-conflict-selection",
        tag: "section",
        classes: [
            "through-the-breach",
            "ttb-active-conflict-selection-app"
        ],
        position: {
            width: 820,
            height: 620
        },
        window: {
            title: "Choose Fate Card",
            resizable: true
        }
    };

    static PARTS = {
        content: {
            template:
                "systems/through-the-breach/templates/ui/active-conflict-selection.hbs"
        }
    };

    constructor(conflictId, defaultSelection, options = {}) {
        super(options);

        this.conflictId = conflictId;
        this.selectedSelection = defaultSelection;

        this.wasResolved = false;
        this.finished = new Promise(resolve => {
            this.finishSelection = resolve;
        });
    }

    async _prepareContext() {
        const presentation =
            await getActiveConflictSelectionPresentation();

        this.presentation = presentation;

        if (presentation.conflictId !== this.conflictId) {
            throw new Error(
                "The active conflict changed while its selection window was open."
            );
        }

        const selected = this.selectedSelection
            ?? presentation.defaultSelection;

        const prepareCards = (cards) =>
            cards.map((card) => {
                const damageResult = presentation.isDamage
                    ? calculateDamageResult(
                        card,
                        presentation.damageTrack
                    )
                    : null;

                const tierLabels = {
                    weak: "Weak",
                    moderate: "Moderate",
                    severe: "Severe"
                };

                return {
                    ...card,

                    selected:
                        card.source === selected?.source &&
                        card.id === selected?.cardId,

                    isDamage: presentation.isDamage,

                    damage: damageResult?.damage ?? null,

                    damageTier: damageResult
                        ? tierLabels[damageResult.tier] ?? "No damage"
                        : null,

                    severeCritical:
                        damageResult?.severeCritical ?? false
                };
            });


        return {
            selection: {
                ...presentation,
                fateCards: prepareCards(
                    presentation.fateCards
                ),
                handCards: prepareCards(
                    presentation.handCards
                )
            },

            hasHandCards:
                presentation.handCards.length > 0
        };
    }

    _onRender(context, options) {
        super._onRender?.(context, options);

        const root = this.element?.matches?.(
            "#ttb-active-conflict-selection"
        )
            ? this.element
            : this.element?.querySelector(
                "#ttb-active-conflict-selection"
            );

        if (!root) return;

        /*
         * Card buttons:
         * Clicking one changes the locally highlighted selection.
         */
        root
            .querySelectorAll("[data-selection-source]")
            .forEach((button) => {
                button.addEventListener(
                    "click",
                    async (event) => {
                        const target = event.currentTarget;

                        if (target.disabled) return;

                        this.selectedSelection = {
                            source:
                            target.dataset.selectionSource,
                            cardId:
                            target.dataset.cardId
                        };

                        await this.render();
                    }
                );
            });

        /*
         * Confirm button:
         * Validate and store the currently highlighted selection.
         */
        const confirmButton = root.querySelector(
            '[data-action="confirm-selection"]'
        );

        confirmButton?.addEventListener(
            "click",
            async () => {
                if (!this.selectedSelection) {
                    ui.notifications.warn(
                        "Select a card before confirming."
                    );
                    return;
                }

                confirmButton.disabled = true;

                try {
                    const cards = [
                        ...(this.presentation?.fateCards ?? []),
                        ...(this.presentation?.handCards ?? [])
                    ];

                    const selectedCard = cards.find(
                        (card) =>
                            card.source === this.selectedSelection.source &&
                            card.id === this.selectedSelection.cardId
                    );

                    if (!selectedCard) {
                        throw new Error(
                            "The highlighted card is no longer available."
                        );
                    }

                    let selectedSuit = null;

                    if (
                        selectedCard.joker === true &&
                        selectedCard.color === "red" &&
                        this.presentation.source?.type !== "damage"
                    ) {
                        selectedSuit = await chooseRedJokerSuit();

                        if (!selectedSuit) {
                            confirmButton.disabled = false;
                            return;
                        }
                    }

                    const confirmation =
                        await confirmActiveConflictSelection({
                            conflictId:
                            this.conflictId,

                            source:
                            this.selectedSelection.source,

                            cardId:
                            this.selectedSelection.cardId,

                            selectedSuit
                        });

                    if (confirmation.requiresTrigger) {
                        const triggerId =
                            await chooseActiveConflictTrigger(
                                confirmation.availableTriggers
                            );

                        await confirmActiveConflictTrigger({
                            conflictId:
                            this.conflictId,

                            triggerId
                        });
                    }

                    this.wasResolved = true;

                    const source = this.presentation.source;
                    ui.notifications.info(
                        source.type === "initiative"
                            ? `${source.label} successfully flipped.`
                            : "Conflict resolved."
                    );

                    await this.close();
                } catch (error) {
                    console.error(
                        "through-the-breach | Conflict selection failed",
                        error
                    );

                    ui.notifications.error(error.message);
                    confirmButton.disabled = false;
                }
            }
        );
    }

    async close(options = {}) {
        if (selectionWindow === this) {
            selectionWindow = null;
        }

        const closed = await super.close(options);
        this.finishSelection(this.wasResolved);
        return closed;
    }
}

export async function openActiveConflictSelectionWindow() {
    const presentation =
        await getActiveConflictSelectionPresentation();

    if (
        selectionWindow &&
        selectionWindow.conflictId !== presentation.conflictId
    ) {
        await selectionWindow.close();
    }

    if (!selectionWindow) {
        selectionWindow =
            new TTBActiveConflictSelection(
                presentation.conflictId,
                presentation.defaultSelection
            );
    }

    await selectionWindow.render(true);

    return selectionWindow;
}

export async function requestAndOpenActiveConflict(
    options = {}
) {
    try {
        const response =
            await requestActiveConflict(
                options
            );

        if (
            response.conflict?.phase ===
            "triggering"
        ) {
            const triggerId =
                await chooseActiveConflictTrigger(
                    response.conflict
                        .availableTriggers
                );

            await confirmActiveConflictTrigger({
                conflictId:
                response.conflict.id,

                triggerId
            });

            ui.notifications.info(
                "Conflict resolved."
            );

            return null;
        }

        /*
         * The GM has now created the conflict and completed
         * all required Fate card flips.
         */
        return openActiveConflictSelectionWindow();

    } catch (error) {
        console.error(
            "through-the-breach | Could not start active conflict",
            error
        );

        await showConflictRequestError(
            error
        );

        return null;
    }
}