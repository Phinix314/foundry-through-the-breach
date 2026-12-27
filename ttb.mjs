import {
    syncActorCardSummary,
    syncAllActorCardSummaries
} from "./module/cards/summary-state.mjs";

import {
    initializeTtbCardDock,
    rerenderTtbCardDock
} from "./module/ui/card-dock.mjs";

import {TTBCharacterData} from "./module/data/character-data.mjs";
import {TTBNpcData} from "./module/data/npc-data.mjs";
import {TTBCharacterSheet} from "./module/sheets/character-sheet.mjs";
import {
    ensureFateDeck,
    ensureConflictPile,
    flipTopCardToConflict,
    syncAllFateCardImages
} from "./module/cards/fate-deck.mjs";
import {
    ensureFlipFateMacro,
    setupFlipFateMacroForCurrentUser
} from "./module/macros/fate-macros.mjs";
import {
    ensureDiscardMacros,
    setupDiscardMacrosForCurrentUser
} from "./module/macros/discard-macros.mjs";
import {
    ensureActorTwistDeck,
    ensureActorTwistDecks,
    getActorTwistDeck,
    addFateCardsToActorDeck,
    setActorDeckComposition,
    syncActorTwistDeckOwnership,
    listFateCardIds
} from "./module/cards/actor-decks.mjs";

import {
    ensureActorTwistHand,
    syncActorTwistHandOwnership,
    drawTwistCardsForActor,
    discardTwistCardFromActorHand,
    cheatFateCardFromActorHand,
    openCheatFateDialogForActor
} from "./module/cards/actor-hands.mjs";

import {
    ensureTwistMacros,
    setupTwistMacrosForCurrentUser
} from "./module/macros/twist-macros.mjs";

import {
    ensureFateDiscard,
    ensureActorTwistDiscard,
    ensureActorTwistDiscards,
    getActorTwistDiscard,
    syncActorTwistDiscardOwnership
} from "./module/cards/discard-piles.mjs";

import {
    resolveCurrentConflict,
    getTopDiscardCards,
    peekFateDiscard,
    peekActorTwistDiscard,
    showPeekFateDiscard,
    showPeekActorTwistDiscard
} from "./module/cards/conflict-resolution.mjs";

import {
    ensureResolveConflictMacro,
    setupResolveConflictMacroForCurrentUser
} from "./module/macros/conflict-macros.mjs";
import {
    reshuffleFateDeck,
    reshuffleActorTwistDeck,
    recycleFateDeckIfEmpty,
    recycleActorTwistDeckIfEmpty,
    prepareFateDeckForDraw,
    prepareActorTwistDeckForDraw,
    announceActorTwistDraw,
} from "./module/cards/deck-recycling.mjs";

import {
    ensureGmDeckToolsMacro,
    setupGmDeckToolsMacroForCurrentUser,
    openAssignTwistDeckDialogFromApi
} from "./module/macros/gm-deck-tools.mjs";

import {
    openTtbCardDockPopout,
    rerenderTtbCardDockPopout,
    isTtbCardDockPopoutOpen
} from "./module/ui/card-dock-popout.mjs";

import {
    initializeReshuffleSocket
} from "./module/cards/reshuffle-socket.mjs";

import {
    initializeActiveConflictSocket,
    requestActiveConflict
} from "./module/cards/conflict-socket.mjs";

import {
    buildSelectionPolicy,
    getActiveConflict,
    createActiveConflict,
    startActiveConflict,
    clearActiveConflictState,
    getActiveConflictSelectionPresentation,
    selectActiveConflictCard,
    getActiveConflictResult,
    resolveActiveConflict
} from "./module/cards/active-conflict.mjs";

import {
    openActiveConflictSelectionWindow,
    requestAndOpenActiveConflict
} from "./module/ui/active-conflict-selection.mjs";

import {
    TTBActor
} from "./module/documents/ttb-actor.mjs";

import {
    TTBNpcSheet
} from "./module/sheets/npc-sheet.mjs";

import {
    TTBToken
} from "./module/canvas/ttb-token.mjs";

import {
    registerDamageChatHooks
} from "./module/ui/damage-flip-dialog.mjs";

const SYSTEM_ID = "through-the-breach";

async function ensureActorCardStacks(actor, { notify = false } = {}) {
    await ensureActorTwistDeck(actor, { notify });
    await ensureActorTwistHand(actor, { notify });
    await ensureActorTwistDiscard(actor, { notify });

    await syncActorTwistDeckOwnership(actor);
    await syncActorTwistHandOwnership(actor);
    await syncActorTwistDiscardOwnership(actor);

    await syncActorCardSummary(actor);
}

function actorCardStacksNeedSync(changes) {
    const flat = foundry.utils.flattenObject(changes ?? {});
    return Object.keys(flat).some((key) => key === "name" || key.startsWith("ownership"));
}

Hooks.once("init", () => {
    console.log(`${SYSTEM_ID} | init`);

    CONFIG.Actor.trackableAttributes = {
        character: {
            bar: ["wounds"],
            value: []
        },

        npc: {
            bar: ["wounds"],
            value: []
        }
    };

    CONFIG.Token.objectClass =
        TTBToken;

    CONFIG.Actor.documentClass =
        TTBActor;

    CONFIG.Actor.dataModels.character =
        TTBCharacterData;

    CONFIG.Actor.dataModels.npc =
        TTBNpcData;

    CONFIG.ui.combat = class TTBCombatTracker extends CONFIG.ui.combat {
        _getEntryContextOptions() {
            const options = super._getEntryContextOptions();
            const reroll = options.find(
                option => option.label === "COMBATANT.ACTIONS.Reroll"
            );

            if (reroll) {
                reroll.onClick = (_event, row) => {
                    const combatant = this.viewed?.combatants.get(row.dataset.combatantId);
                    if (combatant) return this._onRollInitiative(combatant);
                };
            }

            return options;
        }

        async _onRollInitiative(combatant) {
            if (combatant.actor?.type === "npc") {
                if (!game.user.isGM) {
                    ui.notifications.warn(
                        "Only the GM can set NPC initiative."
                    );

                    return this.viewed;
                }

                const initiative =
                    combatant.actor.system
                        .activeValues.initiative.value;

                try {
                    await combatant.parent.setInitiative(
                        combatant.id,
                        initiative
                    );
                } catch (error) {
                    console.error(
                        "through-the-breach | NPC Initiative failed",
                        error
                    );

                    ui.notifications.error(error.message);
                }

                return this.viewed;
            }

            const sheet = combatant.actor?.sheet;

            if (typeof sheet?.flipInitiativeForCombatant !== "function") {
                ui.notifications.warn("This combatant does not support Initiative flips yet.");
                return this.viewed;
            }

            try {
                await sheet.flipInitiativeForCombatant(combatant);
            } catch (error) {
                console.error("through-the-breach | Tracker Initiative failed", error);
                ui.notifications.error(error.message);
            }

            return this.viewed;
        }
    };

    registerDamageChatHooks();

    const {
        Actors
    } = foundry.documents.collections;

    Actors.registerSheet(SYSTEM_ID, TTBCharacterSheet, {
        types: ["character"],
        makeDefault: true,
        label: "Fated Sheet"
    });

    Actors.registerSheet(SYSTEM_ID, TTBNpcSheet, {
        types: ["npc"],
        makeDefault: true,
        label: "NPC Sheet"
    });

    initializeTtbCardDock();
});

Hooks.once("ready", async () => {
    console.log(`${SYSTEM_ID} | ready`);

    game.throughTheBreach = {
        ensureFateDeck,
        ensureFateDiscard,
        ensureConflictPile,
        syncAllFateCardImages,

        ensureActorTwistDeck,
        ensureActorTwistHand,
        ensureActorTwistDiscard,

        ensureActorTwistDiscards,
        getActorTwistDiscard,
        syncActorTwistDiscardOwnership,

        ensureActorCardStacks,

        ensureGmDeckToolsMacro,
        setupGmDeckToolsMacroForCurrentUser,
        openAssignTwistDeckDialog: openAssignTwistDeckDialogFromApi,

        resolveCurrentConflict,
        getTopDiscardCards,
        peekFateDiscard,
        peekActorTwistDiscard,
        showPeekFateDiscard,
        showPeekActorTwistDiscard,

        reshuffleFateDeck,
        reshuffleActorTwistDeck,
        recycleFateDeckIfEmpty,
        recycleActorTwistDeckIfEmpty,

        prepareFateDeckForDraw,
        prepareActorTwistDeckForDraw,
        announceActorTwistDraw,

        ensureFlipFateMacro,
        setupFlipFateMacroForCurrentUser,

        ensureTwistMacros,
        setupTwistMacrosForCurrentUser,

        ensureResolveConflictMacro,
        setupResolveConflictMacroForCurrentUser,

        ensureDiscardMacros,
        setupDiscardMacrosForCurrentUser,

        syncActorCardSummary,
        syncAllActorCardSummaries,
        rerenderTtbCardDock,

        openTtbCardDockPopout,
        rerenderTtbCardDockPopout,
        isTtbCardDockPopoutOpen,

        flipTopCardToConflict,
        drawTwistCardsForActor,
        discardTwistCardFromActorHand,
        cheatFateCardFromActorHand,
        openCheatFateDialogForActor,

        ensureActorTwistDecks,
        getActorTwistDeck,
        addFateCardsToActorDeck,
        setActorDeckComposition,
        syncActorTwistDeckOwnership,

        buildSelectionPolicy,
        getActiveConflict,
        createActiveConflict,
        clearActiveConflictState,
        startActiveConflict,
        getActiveConflictSelectionPresentation,
        selectActiveConflictCard,
        getActiveConflictResult,
        resolveActiveConflict,

        openActiveConflictSelectionWindow,
        requestAndOpenActiveConflict,
        requestActiveConflict,

    };
    initializeReshuffleSocket();
    initializeActiveConflictSocket();

    if (game.user.isGM) {
        try {
            await ensureFateDeck({ notify: true });
            await ensureFateDiscard({ notify: true });
            await ensureConflictPile({ notify: true });

            for (const actor of game.actors.filter((a) => a.type === "character")) {
                await ensureActorCardStacks(actor, { notify: true });
            }

            await syncAllFateCardImages({ notify: true });
            await syncAllActorCardSummaries();
            await rerenderTtbCardDock();

            await ensureFlipFateMacro({ notify: true });
            await ensureTwistMacros({ notify: true });
            await ensureResolveConflictMacro({ notify: true });
            await ensureDiscardMacros({ notify: true });
            await ensureGmDeckToolsMacro({ notify: true });
        } catch (error) {
            console.error(`${SYSTEM_ID} | Failed to prepare TTB system`, error);
            ui.notifications.error("Through the Breach | Failed to prepare system. Check console.");
        }
    }

    try {
        await setupFlipFateMacroForCurrentUser({ notify: false });
        await setupTwistMacrosForCurrentUser({ notify: false });
        await setupResolveConflictMacroForCurrentUser({ notify: false });
        await setupDiscardMacrosForCurrentUser({ notify: false });
        await setupGmDeckToolsMacroForCurrentUser({ notify: false });

        window.setTimeout(() => {
            setupFlipFateMacroForCurrentUser({ notify: false });
            setupTwistMacrosForCurrentUser({ notify: false });
            setupResolveConflictMacroForCurrentUser({ notify: false });
            setupDiscardMacrosForCurrentUser({ notify: false });
            setupGmDeckToolsMacroForCurrentUser({ notify: false });
        }, 2000);
    } catch (error) {
        console.error(`${SYSTEM_ID} | Failed to assign macros`, error);
    }
});

Hooks.on("preCreateActor", (actor) => {
    if (!["character", "npc"].includes(actor.type)) {
        return;
    }

    const isNpc = actor.type === "npc";

    const defaults = {
        "prototypeToken.displayName":
            isNpc
                ? CONST.TOKEN_DISPLAY_MODES.HOVER
                : CONST.TOKEN_DISPLAY_MODES.ALWAYS,

        "prototypeToken.bar1.attribute":
            "wounds",

        "prototypeToken.displayBars":
            isNpc
                ? CONST.TOKEN_DISPLAY_MODES.HOVER
                : CONST.TOKEN_DISPLAY_MODES.OWNER
    };

    if (isNpc) {
        defaults["prototypeToken.actorLink"] = false;
    }

    actor.updateSource(defaults);
});

Hooks.on("createActor", async (actor) => {
    if (!game.user.isGM) return;
    if (actor.type !== "character") return;

    try {
        await ensureActorCardStacks(actor, { notify: true });
        await rerenderTtbCardDock();
    } catch (error) {
        console.error(`${SYSTEM_ID} | Failed to create actor card stacks`, error);
    }
});

Hooks.on("updateActor", async (actor, changes) => {
    if (!game.user.isGM) return;
    if (actor.type !== "character") return;
    if (!actorCardStacksNeedSync(changes)) return;

    try {
        await ensureActorCardStacks(actor);
        await rerenderTtbCardDock();
    } catch (error) {
        console.error(`${SYSTEM_ID} | Failed to sync actor card stacks`, error);
    }

    window.requestAnimationFrame(() => {
        for (
            const token
            of actor.getActiveTokens()
            ) {
            token.drawBars();
        }
    });
});