import {
    CONFLICT_PILE_NAME,
    flipTopCardToConflict
} from "./fate-deck.mjs";

import {
    getActorTwistHand,
    cheatFateCardFromActorHand
} from "./actor-hands.mjs";

import {
    resolveCurrentConflict
} from "./conflict-resolution.mjs";

const SYSTEM_ID = "through-the-breach";
const ACTIVE_CONFLICT_FLAG = "activeConflict";

const RED_JOKER_SUITS = Object.freeze({
    rams: "Rams",
    crows: "Crows",
    tomes: "Tomes",
    masks: "Masks"
});

function normalizeSuitList(suits = []) {
    const list = Array.isArray(suits)
        ? suits
        : [suits];

    return list
        .map((suit) =>
            String(suit ?? "").toLowerCase()
        )
        .filter((suit) =>
            Object.hasOwn(
                RED_JOKER_SUITS,
                suit
            )
        );
}

function hasRequiredSuits(
    resultSuits,
    requiredSuits
) {
    const available = new Map();

    for (const suit of resultSuits) {
        available.set(
            suit,
            (available.get(suit) ?? 0) + 1
        );
    }

    for (const requiredSuit of requiredSuits) {
        const remaining =
            available.get(requiredSuit) ?? 0;

        if (remaining < 1) {
            return false;
        }

        available.set(
            requiredSuit,
            remaining - 1
        );
    }

    return true;
}

function normalizeConflictTrigger(trigger = {}) {
    const source = trigger ?? {};

    return {
        id:
            String(source.id ?? ""),

        name:
            String(source.name ?? "").trim(),

        description:
            String(source.description ?? "").trim(),

        requiredSuits:
            normalizeSuitList(
                source.requiredSuits
            )
    };
}

export async function getAttackDamageTrack(
    actorUuid,
    attackId
) {
    const actor = await fromUuid(actorUuid);

    if (!actor) {
        throw new Error("Damage actor could not be found.");
    }

    const rawIndex = String(attackId ?? "");
    const index = Number(rawIndex);

    if (
        !/^\d+$/.test(rawIndex) ||
        !Number.isSafeInteger(index)
    ) {
        throw new Error("Invalid attack index.");
    }

    const attack = actor.system.attacks?.[index];

    if (!attack) {
        throw new Error("Attack could not be found.");
    }

    const track = attack.damageTrack;

    for (const tier of ["weak", "moderate", "severe"]) {
        if (
            !Number.isInteger(track?.[tier]) ||
            track[tier] < 0
        ) {
            throw new Error(
                `${attack.name} requires a complete damage track.`
            );
        }
    }

    return {
        weak: track.weak,
        moderate: track.moderate,
        severe: track.severe
    };
}

async function getSourceTriggers(actorUuid, source) {
    if (!["skill", "attack"].includes(source?.type)) {
        return [];
    }

    const actor = await fromUuid(actorUuid);

    if (!actor) {
        throw new Error(
            `Conflict actor could not be found: ${actorUuid}`
        );
    }

    let attack = null;
    let skillId = source.id;

    if (source.type === "attack") {
        const rawIndex = String(source.id ?? "");
        const index = Number(rawIndex);

        if (
            !/^\d+$/.test(rawIndex) ||
            !Number.isSafeInteger(index) ||
            !actor.system.attacks?.[index]
        ) {
            throw new Error("The conflict attack could not be found.");
        }

        attack = actor.system.attacks[index];
        skillId = attack.skillId;
    }

    const skill = Array.from(actor.system.skills ?? [])
        .find(candidate => candidate.id === skillId);

    if (!skill) {
        throw new Error(
            `Conflict skill could not be found: ${skillId}`
        );
    }

    const prepareTriggers = (triggers, prefix = "") =>
        Array.from(triggers ?? [])
            .map(trigger => normalizeConflictTrigger(trigger))
            .filter(trigger =>
                trigger.id &&
                trigger.name &&
                trigger.requiredSuits.length > 0
            )
            .map(trigger => ({
                ...trigger,
                id: `${prefix}${trigger.id}`
            }));

    if (!attack) {
        return prepareTriggers(skill.triggers);
    }

    return [
        ...prepareTriggers(skill.triggers, "skill:"),
        ...prepareTriggers(attack.triggers, "attack:")
    ];
}

function getAvailableConflictTriggers(
    sourceTriggers = [],
    resultSuits = []
) {
    const normalizedResultSuits =
        normalizeSuitList(resultSuits);

    return Array.from(sourceTriggers ?? [])
        .map((trigger) =>
            normalizeConflictTrigger(trigger)
        )
        .filter((trigger) =>
            trigger.id &&
            trigger.name &&
            trigger.requiredSuits.length > 0 &&
            hasRequiredSuits(
                normalizedResultSuits,
                trigger.requiredSuits
            )
        );
}

let conflictCreationPending = false;

function requireGm() {
    if (!game.user.isGM) {
        throw new Error("Only a GM may change the active conflict.");
    }
}

function getConflictPile() {
    const pile = game.cards.getName(CONFLICT_PILE_NAME);

    if (!pile) {
        throw new Error("Current Conflict pile does not exist.");
    }

    return pile;
}

function integer(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number)
        ? Math.trunc(number)
        : fallback;
}

export function calculateDamageAccuracyModifier(
    difference
) {
    if (difference === null || difference === undefined) {
        return 0;
    }

    if (!Number.isInteger(difference) || difference < 0) {
        throw new Error(
            "Damage accuracy requires a successful attack."
        );
    }

    if (difference >= 20) return 2;
    if (difference >= 10) return 1;
    if (difference >= 5) return 0;

    return -1;
}

export function calculateDamageResult(card, track) {
    const { joker, color, value } = card;

    if (joker && color === "black") {
        return {
            tier: null,
            damage: 0,
            severeCritical: false
        };
    }

    if (
        joker
            ? color !== "red"
            : !Number.isInteger(value) ||
            value < 1 ||
            value > 13
    ) {
        throw new Error("Invalid damage card.");
    }

    const tier =
        joker || value >= 11
            ? "severe"
            : value >= 6
                ? "moderate"
                : "weak";

    const damage = track?.[tier];

    if (!Number.isInteger(damage) || damage < 0) {
        throw new Error(
            `Missing or invalid ${tier} damage.`
        );
    }

    return {
        tier,
        damage,
        severeCritical: joker === true
    };
}

function formatFlipModifier(value) {
    const modifier = integer(value);

    if (modifier === 0) {
        return "";
    }

    const symbol = modifier > 0 ? "+" : "−";

    return symbol.repeat(Math.abs(modifier));
}

export function buildSelectionPolicy(flipModifier, overrides = {}) {
    const modifier = integer(flipModifier);
    const negative = modifier < 0;

    const defaults = {
        fateSelection: negative ? "lowest-only" : "choose",
        defaultFateSelection: negative ? "lowest" : "highest",

        cheat: {
            allowed: !negative,
            maximumCards: 1,
            source: "actor-hand"
        }
    };

    return foundry.utils.mergeObject(
        defaults,
        overrides,
        {
            inplace: false,
            recursive: true
        }
    );
}

export function getActiveConflict() {
    const pile = game.cards.getName(CONFLICT_PILE_NAME);
    if (!pile) return null;

    const conflict = pile.getFlag(
        SYSTEM_ID,
        ACTIVE_CONFLICT_FLAG
    );

    return conflict
        ? foundry.utils.deepClone(conflict)
        : null;
}

export async function createActiveConflict({
                                               actorUuid,
                                               requestedBy = game.user.id,
                                               source,
                                               actingValue = 0,
                                               actingValueModifier = 0,
                                               tn = null,
                                               inherentSuits = [],
                                               situationalSuits = [],
                                               tnSuits = [],
                                               inherentFlipModifier = 0,
                                               situationalFlipModifier = 0,
                                               selectionOverrides = {}
                                           } = {}) {
    requireGm();

    /*
     * This prevents two requests handled by this GM from passing
     * the availability check at the same time.
     */
    if (conflictCreationPending) {
        throw new Error("Another conflict is currently being created.");
    }

    conflictCreationPending = true;

    try {
        const pile = getConflictPile();
        const existingConflict = getActiveConflict();

        if (existingConflict) {
            throw new Error(
                `A conflict is already active: ${
                    existingConflict.source?.label ?? existingConflict.id
                }`
            );
        }

        if (pile.cards.size > 0) {
            throw new Error(
                "Current Conflict already contains cards. Resolve or clear it first."
            );
        }

        if (!actorUuid) {
            throw new Error("An actor UUID is required.");
        }

        if (!source?.label) {
            throw new Error("The conflict source requires a label.");
        }

        const normalizedActingValue =
            integer(actingValue);

        const normalizedActingValueModifier =
            integer(actingValueModifier);

        const inherentFlip =
            integer(inherentFlipModifier);

        const situationalFlip =
            integer(situationalFlipModifier);

        const flipModifier =
            inherentFlip + situationalFlip;

        const parsedTn =
            tn === null || tn === ""
                ? null
                : integer(tn);

        const sourceTriggers =
            await getSourceTriggers(
                actorUuid,
                source
            );

        const damageTrack =
            source.type === "damage"
                ? await getAttackDamageTrack(
                    actorUuid,
                    source.id
                )
                : null;

        const conflict = {
            version: 2,
            id: foundry.utils.randomID(16),
            phase: "locked",

            actorUuid,
            requestedBy,

            source: {
                type: source.type ?? "unknown",
                id: source.id ?? null,
                label: source.label
            },

            sourceTriggers,
            damageTrack,

            actingValue:
            normalizedActingValue,

            actingValueModifier:
            normalizedActingValueModifier,

            tn: parsedTn,

            inherentSuits:
                normalizeSuitList(inherentSuits),

            situationalSuits:
                normalizeSuitList(situationalSuits),

            tnSuits:
                normalizeSuitList(tnSuits),

            inherentFlipModifier:
            inherentFlip,

            situationalFlipModifier:
            situationalFlip,

            flipModifier,

            cardCount: 1 + Math.abs(flipModifier),

            selectionPolicy: buildSelectionPolicy(
                flipModifier,
                selectionOverrides
            ),

            flippedCardIds: [],
            selectedCardId: null,

            availableTriggers: [],
            declaredTriggerId: null,
            declaredTrigger: null,
            triggerDeclaredBy: null,
            triggerDeclaredAt: null,

            createdAt: Date.now()
        };

        await pile.setFlag(
            SYSTEM_ID,
            ACTIVE_CONFLICT_FLAG,
            conflict
        );

        return foundry.utils.deepClone(conflict);
    } finally {
        conflictCreationPending = false;
    }
}

export async function startActiveConflict(options = {}) {
    requireGm();

    const conflict = await createActiveConflict(options);
    const pile = getConflictPile();

    try {
        const actor = await fromUuid(conflict.actorUuid);

        if (!actor) {
            throw new Error(
                `Conflict actor could not be found: ${conflict.actorUuid}`
            );
        }

        conflict.phase = "flipping";

        await pile.setFlag(
            SYSTEM_ID,
            ACTIVE_CONFLICT_FLAG,
            conflict
        );

        for (let index = 0; index < conflict.cardCount; index += 1) {
            const card = await flipTopCardToConflict({
                actor,
                chat: false,
                conflictId: conflict.id
            });

            conflict.flippedCardIds.push(card.id);

            /*
             * Save after every card so a partial failure or disconnect
             * does not lose track of cards already moved.
             */
            await pile.setFlag(
                SYSTEM_ID,
                ACTIVE_CONFLICT_FLAG,
                conflict
            );
        }

        conflict.phase = "selecting";

        await pile.setFlag(
            SYSTEM_ID,
            ACTIVE_CONFLICT_FLAG,
            conflict
        );

        // Verify that the flipped cards can be presented before reporting success.
        await getActiveConflictSelectionPresentation();

        return foundry.utils.deepClone(conflict);
    } catch (error) {
    if (getActiveConflict()?.id !== conflict.id) throw error;

    try {
        // Don't discard manual cards or cards belonging to another conflict.
        const cards = [...pile.cards];
        if (cards.some(card =>
            card.getFlag(SYSTEM_ID, "conflictId") !== conflict.id
        )) {
            throw new Error("The pile contains a card this conflict does not own.");
        }

        if (cards.length) {
            await resolveCurrentConflict({
                chat: false,
                clearStructuredState: false
            });
        }

        if (pile.cards.size) {
            throw new Error("Some conflict cards could not be discarded.");
        }

        await clearActiveConflictState({ expectedId: conflict.id });
    } catch (cleanupError) {
        console.error("through-the-breach | Conflict cleanup failed", cleanupError);
        throw new Error(
            `${error.message} Automatic cleanup could not finish. ` +
            "Ask the GM to use Resolve Conflict."
        );
    }

    throw error;
    }
}

export async function clearActiveConflictState({
                                                   expectedId = null
                                               } = {}) {
    requireGm();

    const pile = getConflictPile();
    const existingConflict = getActiveConflict();

    if (!existingConflict) return null;

    /*
     * Normal resolution can provide expectedId so that an old
     * operation cannot accidentally clear a newer conflict.
     * A GM recovery button may omit it to force-clear the lock.
     */
    if (
        expectedId &&
        existingConflict.id !== expectedId
    ) {
        throw new Error(
            "The active conflict changed before it could be cleared."
        );
    }

    await pile.unsetFlag(
        SYSTEM_ID,
        ACTIVE_CONFLICT_FLAG
    );

    return existingConflict;
}

function getCardFaceImage(card) {
    const face = card.faces?.[card.face ?? 0];

    return face?.img
        ?? card.img
        ?? "icons/svg/card-joker.svg";
}

function formatSelectionCard(card, source) {
    return {
        id: card.id,
        source,
        name: card.name,
        value: integer(
            card.getFlag(SYSTEM_ID, "value")
            ?? card.value
        ),
        suit: card.getFlag(SYSTEM_ID, "suit")
            ?? card.suit
            ?? "",
        suitLabel: card.getFlag(SYSTEM_ID, "suitLabel")
            ?? card.suit
            ?? "",
        joker: card.getFlag(SYSTEM_ID, "joker") ?? false,
        color: card.getFlag(SYSTEM_ID, "color") ?? "",
        img: getCardFaceImage(card),
        selectable: false,
        defaultSelected: false,
        isCheat: source === "hand"
    };
}

function sortCardsHighestFirst(cards) {
    return [...cards].sort((a, b) => {
        if (b.value !== a.value) {
            return b.value - a.value;
        }

        return a.name.localeCompare(b.name);
    });
}

function findConflictHand(actor, requesterId) {
    if (!actor) return null;

    const ownHand = getActorTwistHand(actor);
    if (ownHand) return { actor, hand: ownHand };

    // An unlinked token can use its underlying character's hand.
    if (!actor.isToken) return null;

    const character = game.actors.get(actor.token.actorId);
    const requester = game.users.get(requesterId);

    if (!character || !requester) return null;
    if (!requester.isGM && !character.testUserPermission(requester, "OWNER")) {
        return null;
    }

    const hand = getActorTwistHand(character);
    return hand ? { actor: character, hand } : null;
}

export async function getActiveConflictSelectionPresentation() {
    const conflict = getActiveConflict();

    if (!conflict) {
        throw new Error("No active conflict exists.");
    }

    if (conflict.phase !== "selecting") {
        throw new Error(
            `Conflict cannot select cards during phase "${conflict.phase}".`
        );
    }

    const pile = getConflictPile();
    const actor = await fromUuid(conflict.actorUuid);

    if (!actor) {
        throw new Error(
            `Conflict actor could not be found: ${conflict.actorUuid}`
        );
    }

    const fateCards = conflict.flippedCardIds.map((cardId) => {
        const card = pile.cards.get(cardId);

        if (!card) {
            throw new Error(
                `Flipped card ${cardId} is missing from Current Conflict.`
            );
        }

        const cardConflictId = card.getFlag(
            SYSTEM_ID,
            "conflictId"
        );

        if (cardConflictId !== conflict.id) {
            throw new Error(
                `Card ${card.name} does not belong to conflict ${conflict.id}.`
            );
        }

        return formatSelectionCard(card, "fate");
    });

    if (fateCards.length !== conflict.cardCount) {
        throw new Error(
            `Conflict expected ${conflict.cardCount} flipped cards but found ${fateCards.length}.`
        );
    }

    const sortedFateCards = sortCardsHighestFirst(fateCards);
    const policy = conflict.selectionPolicy;

    const blackJoker = sortedFateCards.find(
        (card) =>
            card.joker === true &&
            card.color === "black"
    );

    const redJoker = sortedFateCards.find(
        (card) =>
            card.joker === true &&
            card.color === "red"
    );

    let defaultFateCard = null;

    if (blackJoker) {
        /*
         * A flipped Black Joker must be used, regardless of
         * positive or negative Fate modifiers.
         */
        defaultFateCard = blackJoker;

        for (const card of sortedFateCards) {
            card.selectable = card.id === blackJoker.id;
            card.defaultSelected = card.id === blackJoker.id;
        }
    } else {
        if (redJoker) {
            defaultFateCard = redJoker;
        } else if (policy.defaultFateSelection === "lowest") {
            defaultFateCard =
                sortedFateCards[sortedFateCards.length - 1];
        } else {
            defaultFateCard = sortedFateCards[0];
        }

        for (const card of sortedFateCards) {
            switch (policy.fateSelection) {
                case "lowest-only":
                    card.selectable =
                        card.id === sortedFateCards.at(-1)?.id ||
                        card.id === redJoker?.id;
                    break;

                case "highest-only":
                    card.selectable =
                        card.id === sortedFateCards[0]?.id;
                    break;

                case "choose":
                    card.selectable = true;
                    break;

                default:
                    throw new Error(
                        `Unknown Fate selection rule: ${policy.fateSelection}`
                    );
            }

            card.defaultSelected =
                card.id === defaultFateCard?.id;
        }
    }

    const handCards = [];

    if (
        !blackJoker &&
        policy.cheat?.allowed === true &&
        policy.cheat?.source === "actor-hand"
    ) {
        const hand = findConflictHand(actor, conflict.requestedBy)?.hand;

        const formattedHandCards = sortCardsHighestFirst(
            hand?.cards.map(card => formatSelectionCard(card, "hand")) ?? []
        );

        for (const card of formattedHandCards) {
            card.selectable = true;
            handCards.push(card);
        }
    }

    const inherentSuits =
        normalizeSuitList(
            conflict.inherentSuits
        );

    const situationalSuits =
        normalizeSuitList(
            conflict.situationalSuits
        );

    const actingSuits = [
        ...inherentSuits.map((suit) => ({
            id: suit,
            label: RED_JOKER_SUITS[suit],
            sourceLabel:
                `From ${conflict.source?.label ?? "skill"}`
        })),

        ...situationalSuits.map((suit) => ({
            id: suit,
            label: RED_JOKER_SUITS[suit],
            sourceLabel:
                "From situational modifier"
        }))
    ];

    const tnSuits =
        normalizeSuitList(
            conflict.tnSuits
        );

    const hasNumericTn =
        conflict.tn !== null &&
        conflict.tn !== undefined;

    const hasSuitTn =
        tnSuits.length > 0;

    const targetSuits =
        tnSuits.map((suit) => ({
            id: suit,
            label: RED_JOKER_SUITS[suit]
        }));

    return {
        conflictId: conflict.id,
        actorUuid: actor.uuid,
        actorName: actor.name,

        source: foundry.utils.deepClone(conflict.source),

        isDamage:
            conflict.source?.type === "damage",

        damageTrack:
            conflict.damageTrack
                ? foundry.utils.deepClone(conflict.damageTrack)
                : null,

        actingValue:
            integer(conflict.actingValue),

        actingValueModifier:
            integer(conflict.actingValueModifier),

        modifiedActingValue:
            integer(conflict.actingValue) +
            integer(conflict.actingValueModifier),
        actingSuits,
        tn: hasNumericTn
            ? integer(conflict.tn)
            : null,

        tnSuits,
        targetSuits,
        hasNumericTn,
        hasSuitTn,
        hasTarget:
            hasNumericTn || hasSuitTn,
        flipModifier: conflict.flipModifier,
        flipLabel: formatFlipModifier(conflict.flipModifier),
        selectionPolicy: foundry.utils.deepClone(policy),

        fateCards: sortedFateCards,
        handCards,

        defaultSelection: defaultFateCard
            ? {
                source: "fate",
                cardId: defaultFateCard.id
            }
            : null
    };
}

export async function selectActiveConflictCard({
                                                   conflictId,
                                                   source,
                                                   cardId,
                                                   selectedSuit = null,
                                                   selectedBy = game.user.id
                                               } = {}) {
    requireGm();

    const conflict = getActiveConflict();

    if (!conflict) {
        throw new Error("No active conflict exists.");
    }

    if (conflict.id !== conflictId) {
        throw new Error(
            "The active conflict changed before the card was selected."
        );
    }

    if (conflict.phase !== "selecting") {
        throw new Error(
            `Conflict cannot accept a selection during phase "${conflict.phase}".`
        );
    }

    const presentation =
        await getActiveConflictSelectionPresentation();

    let candidates;

    switch (source) {
        case "fate":
            candidates = presentation.fateCards;
            break;

        case "hand":
            candidates = presentation.handCards;
            break;

        default:
            throw new Error(
                `Unknown selection source: ${source}`
            );
    }

    const selectedCard = candidates.find(
        (card) => card.id === cardId
    );

    if (!selectedCard) {
        throw new Error(
            "The selected card is not part of the legal selection."
        );
    }

    if (!selectedCard.selectable) {
        throw new Error(
            `${selectedCard.name} cannot be selected for this conflict.`
        );
    }

    const isRedJoker =
        selectedCard.joker === true &&
        selectedCard.color === "red";

    let resolvedSuit = selectedCard.suit;
    let resolvedSuitLabel = selectedCard.suitLabel;

    if (
        isRedJoker &&
        conflict.source?.type !== "damage"
    ) {
        resolvedSuit = String(
            selectedSuit ?? ""
        ).toLowerCase();

        resolvedSuitLabel =
            RED_JOKER_SUITS[resolvedSuit];

        if (!resolvedSuitLabel) {
            throw new Error(
                "A valid suit must be chosen for the Red Joker."
            );
        }
    }
    let confirmedCardId = selectedCard.id;

    if (source === "hand") {
        const actor = await fromUuid(conflict.actorUuid);
        const match = findConflictHand(actor, conflict.requestedBy);

        if (!match?.hand.cards.has(selectedCard.id)) {
            throw new Error("The selected card is no longer in this character's hand.");
        }

        const movedCard = await cheatFateCardFromActorHand(
            match.actor,
            selectedCard.id,
            { chat: false }
        );

        if (!movedCard) {
            throw new Error(
                "The selected hand card could not be moved into the conflict."
            );
        }

        confirmedCardId = movedCard.id;
    }

    conflict.selectedCardId = confirmedCardId;
    conflict.selectedCardSource = selectedCard.source;
    conflict.selectedSuit =
        isRedJoker && conflict.source?.type !== "damage"
            ? resolvedSuit
            : null;
    conflict.selectedBy = selectedBy;
    conflict.selectedAt = Date.now();

    /*
     * Snapshot the relevant card information. The final resolver
     * should not depend on mutable presentation data.
     */
    conflict.selectedCard = {
        id: confirmedCardId,
        source: selectedCard.source,
        name: selectedCard.name,
        value: selectedCard.value,
        suit: resolvedSuit,
        suitLabel: resolvedSuitLabel,
        joker: selectedCard.joker,
        color: selectedCard.color,
        img: selectedCard.img,
        isCheat: selectedCard.isCheat,
    };

    const resultSuits = [
        ...normalizeSuitList(
            conflict.inherentSuits
        ),

        ...normalizeSuitList(
            conflict.situationalSuits
        ),

        ...(Object.hasOwn(
            RED_JOKER_SUITS,
            resolvedSuit
        )
            ? [resolvedSuit]
            : [])
    ];

    conflict.availableTriggers =
        getAvailableConflictTriggers(
            conflict.sourceTriggers,
            resultSuits
        );

    conflict.phase =
        conflict.availableTriggers.length > 0
            ? "triggering"
            : "selected";

    const pile = getConflictPile();

    await pile.setFlag(
        SYSTEM_ID,
        ACTIVE_CONFLICT_FLAG,
        conflict
    );

    return foundry.utils.deepClone(conflict);
}

export async function declareActiveConflictTrigger({
                                                       conflictId,
                                                       triggerId = null,
                                                       declaredBy = game.user.id
                                                   } = {}) {
    requireGm();

    const conflict = getActiveConflict();

    if (!conflict) {
        throw new Error(
            "No active conflict exists."
        );
    }

    if (conflict.id !== conflictId) {
        throw new Error(
            "The active conflict changed before the trigger was declared."
        );
    }

    if (conflict.phase !== "triggering") {
        throw new Error(
            `Conflict cannot accept a trigger during phase "${conflict.phase}".`
        );
    }

    const declaringUser =
        game.users.get(declaredBy);

    if (
        conflict.selectedBy !== declaredBy &&
        !declaringUser?.isGM
    ) {
        throw new Error(
            "Only the player who selected the card may declare its trigger."
        );
    }

    const normalizedTriggerId =
        triggerId
            ? String(triggerId)
            : null;

    let declaredTrigger = null;

    if (normalizedTriggerId) {
        declaredTrigger =
            Array.from(
                conflict.availableTriggers ?? []
            ).find((trigger) =>
                trigger.id === normalizedTriggerId
            ) ?? null;

        if (!declaredTrigger) {
            throw new Error(
                "The selected trigger is not available for this result."
            );
        }
    }

    conflict.declaredTriggerId =
        declaredTrigger?.id ?? null;

    conflict.declaredTrigger =
        declaredTrigger
            ? foundry.utils.deepClone(
                declaredTrigger
            )
            : null;

    conflict.triggerDeclaredBy =
        declaredBy;

    conflict.triggerDeclaredAt =
        Date.now();

    conflict.phase = "selected";

    const pile = getConflictPile();

    await pile.setFlag(
        SYSTEM_ID,
        ACTIVE_CONFLICT_FLAG,
        conflict
    );

    return foundry.utils.deepClone(
        conflict
    );
}

export function getActiveConflictResult() {
    const conflict = getActiveConflict();

    if (!conflict) {
        throw new Error("No active conflict exists.");
    }

    if (conflict.phase !== "selected") {
        throw new Error(
            `Conflict has no confirmed result during phase "${conflict.phase}".`
        );
    }

    const selectedCard = conflict.selectedCard;

    if (
        !selectedCard ||
        selectedCard.id !== conflict.selectedCardId
    ) {
        throw new Error(
            "The active conflict has no valid selected-card snapshot."
        );
    }

    if (conflict.source?.type === "damage") {
        const damageResult = calculateDamageResult(
            selectedCard,
            conflict.damageTrack
        );

        const pile = getConflictPile();

        const unselectedFateCards =
            (conflict.flippedCardIds ?? [])
                .map(id => pile.cards.get(id))
                .filter(card =>
                    card &&
                    card.id !== conflict.selectedCardId
                )
                .map(card =>
                    formatSelectionCard(card, "fate")
                );

        return {
            conflictId: conflict.id,
            actorUuid: conflict.actorUuid,

            source:
                foundry.utils.deepClone(conflict.source),

            damageTrack:
                foundry.utils.deepClone(conflict.damageTrack),

            damage: damageResult.damage,
            tier: damageResult.tier,
            severeCritical: damageResult.severeCritical,

            flipModifier: conflict.flipModifier,

            selectedCard:
                foundry.utils.deepClone(selectedCard),

            unselectedFateCards
        };
    }

    const actingValue =
        integer(conflict.actingValue);

    const actingValueModifier =
        integer(conflict.actingValueModifier);

    const modifiedActingValue =
        actingValue + actingValueModifier;

    const cardValue =
        integer(selectedCard.value);

    const total =
        modifiedActingValue + cardValue;

    const tn = conflict.tn === null
        ? null
        : integer(conflict.tn);

    const inherentSuits =
        normalizeSuitList(
            conflict.inherentSuits
        );

    const cardSuit =
        Object.hasOwn(
            RED_JOKER_SUITS,
            selectedCard.suit
        )
            ? selectedCard.suit
            : null;

    const situationalSuits =
        normalizeSuitList(
            conflict.situationalSuits
        );

    const resultSuits = [
        ...inherentSuits,
        ...situationalSuits,
        ...(cardSuit ? [cardSuit] : [])
    ]

    const availableTriggers =
        getAvailableConflictTriggers(
            conflict.sourceTriggers,
            resultSuits
        );

    const tnSuits =
        normalizeSuitList(
            conflict.tnSuits
        );

    const hasNumericTn =
        tn !== null;

    const hasSuitTn =
        tnSuits.length > 0;

    const hasTarget =
        hasNumericTn || hasSuitTn;

    const difference = hasNumericTn
        ? total - tn
        : null;

    const numberMet = hasNumericTn
        ? difference >= 0
        : true;

    const suitsMet =
        hasRequiredSuits(
            resultSuits,
            tnSuits
        );

    const success = hasTarget
        ? numberMet && suitsMet
        : null;

    const marginCount = !hasTarget
        ? null
        : !hasNumericTn
            ? 0
            : !success && numberMet && !suitsMet
                ? 0
                : Math.floor(
                    Math.abs(difference) / 5
                );

    const pile = getConflictPile();

    const unselectedFateCards =
        (conflict.flippedCardIds ?? [])
            .map((id) => pile.cards.get(id))
            .filter((card) =>
                card &&
                card.id !== conflict.selectedCardId
            )
            .map((card) =>
                formatSelectionCard(card, "fate")
            );

    return {
        conflictId: conflict.id,
        actorUuid: conflict.actorUuid,
        source: foundry.utils.deepClone(conflict.source),

        actingValue,
        actingValueModifier,
        modifiedActingValue,
        cardValue,
        total,

        tn,

        hasTarget,
        hasNumericTn,
        hasSuitTn,

        difference,
        success,
        numberMet,
        suitsMet,

        inherentSuits,
        situationalSuits,
        resultSuits,
        availableTriggers,

        declaredTriggerId:
            conflict.declaredTriggerId ?? null,

        declaredTrigger:
            conflict.declaredTrigger
                ? foundry.utils.deepClone(
                    conflict.declaredTrigger
                )
                : null,

        tnSuits,


        marginType:
            !hasTarget
                ? null
                : success
                    ? "success"
                    : "failure",

        marginCount,

        selectedCard:
            foundry.utils.deepClone(selectedCard),

        unselectedFateCards,

        requiresSuitChoice:
            selectedCard.joker === true &&
            selectedCard.color === "red" &&
            !RED_JOKER_SUITS[selectedCard.suit]
    };
}

function escapeChat(value) {
    return foundry.utils.escapeHTML(
        String(value ?? "")
    );
}

function renderSuitSymbols(
    suits = [],
    {
        sourceLabel = null,
        requiredByTn = false,
        requiredByTrigger = null
    } = {}
) {
    return normalizeSuitList(suits)
        .map((suit) => {
            const suitLabel =
                RED_JOKER_SUITS[suit];

            const origin = requiredByTn
                ? "Required by TN"
                : requiredByTrigger
                    ? `Required by ${requiredByTrigger}`
                    : sourceLabel
                        ? `From ${sourceLabel}`
                        : "";

            const tooltip = origin
                ? `${suitLabel} — ${origin}`
                : suitLabel;

            return `
                <span
                    class="
                        ttb-conflict-suit
                        ttb-conflict-suit--${suit}
                    "
                    data-tooltip="${escapeChat(tooltip)}"
                    aria-label="${escapeChat(suitLabel)}"
                ></span>
            `;
        })
        .join("");
}

function renderDeclaredTrigger(
    trigger = null
) {
    if (!trigger) {
        return "";
    }

    const requiredSuitsHtml =
        renderSuitSymbols(
            trigger.requiredSuits,
            {
                requiredByTrigger:
                trigger.name
            }
        );

    return `
        <section class="ttb-conflict-triggers">
            <div class="ttb-conflict-triggers__heading">
                Declared Trigger
            </div>

            <div class="ttb-conflict-triggers__list">
                <details
                    class="
                        ttb-conflict-trigger
                        ttb-conflict-trigger--declared
                    "
                >
                    <summary>
                        <span class="ttb-conflict-trigger__suits">
                            ${requiredSuitsHtml}
                        </span>

                        <strong class="ttb-conflict-trigger__name">
                            ${escapeChat(trigger.name)}
                        </strong>

                        <span
                            class="ttb-conflict-trigger__indicator"
                            aria-hidden="true"
                        >
                            ›
                        </span>
                    </summary>

                    <div class="ttb-conflict-trigger__description">
                        ${escapeChat(trigger.description)}
                    </div>
                </details>
            </div>
        </section>
    `;
}

function renderDamageResult(result) {
    const card = result.selectedCard;
    const track = result.damageTrack;

    const tierLabel = {
        weak: "Weak",
        moderate: "Moderate",
        severe: "Severe"
    }[result.tier] ?? "No damage";

    return `
        <div class="ttb-chat-card ttb-conflict-result">
            <h3 class="ttb-conflict-title">
                ${escapeChat(result.source.label)}
            </h3>

            <div class="ttb-conflict-main">
                <div class="ttb-conflict-selected">
                    <span class="ttb-conflict-selected__label">
                        Selected
                    </span>

                    <div class="ttb-conflict-card-stack">
                        <img
                            class="ttb-conflict-selected__card"
                            src="${escapeChat(card.img)}"
                            alt="${escapeChat(card.name)}"
                        >

                        ${card.isCheat ? `
                            <span class="ttb-conflict-cheat">
                                Cheated
                            </span>
                        ` : ""}
                    </div>
                </div>

                <div class="ttb-conflict-summary">
                    <div class="ttb-conflict-number-row">
                        <span class="ttb-conflict-number-label">
                            Damage
                        </span>

                        <strong class="ttb-conflict-number">
                            ${result.damage}
                        </strong>
                    </div>

                    <small>
                        ${track.weak}/${track.moderate}/${track.severe}
                    </small>

                    <div class="ttb-conflict-outcome
                                ttb-conflict-outcome--neutral">
                        <strong>${tierLabel}</strong>
                    </div>

                    ${result.severeCritical ? `
                        <strong>
                            Severe Critical Effect
                        </strong>
                    ` : ""}
                </div>
            </div>
        </div>
    `;
}

function renderActiveConflictResult(result) {

    if (result.source?.type === "damage") {
        return renderDamageResult(result);
    }

    const card = result.selectedCard;
    const hasTarget = result.hasTarget;

    const outcome = !hasTarget
        ? "Result"
        : result.success
            ? "Success"
            : "Failure";

    const outcomeClass = !hasTarget
        ? "neutral"
        : result.success
            ? "success"
            : "failure";

    const degreeType =
        result.success
            ? "Success"
            : "Failure";

    const degreeWord =
        result.marginCount === 1
            ? "Degree"
            : "Degrees";

    const degreeText = hasTarget
        ? `${result.marginCount} ${degreeWord} of ${degreeType}`
        : "";

    const actingValueModifierText =
        result.actingValueModifier === 0
            ? ""
            : result.actingValueModifier > 0
                ? ` + AV modifier ${result.actingValueModifier}`
                : ` - AV modifier ${Math.abs(
                    result.actingValueModifier
                )}`;

    const calculationTooltip =
        `Acting Value ${result.actingValue}` +
        actingValueModifierText +
        ` + Card ${result.cardValue} = ` +
        `${result.total}`;

    const targetTooltipParts = [
        calculationTooltip
    ];

    if (result.hasNumericTn) {
        targetTooltipParts.push(
            result.numberMet
                ? "TN number met"
                : "TN number not met"
        );
    }

    if (result.hasSuitTn) {
        targetTooltipParts.push(
            result.suitsMet
                ? "Required suits met"
                : "Required suits missing"
        );
    }

    const outcomeTooltip =
        targetTooltipParts.join(" · ");

    const cardSuit =
        Object.hasOwn(
            RED_JOKER_SUITS,
            card.suit
        )
            ? [card.suit]
            : [];

    const resultSuitsHtml = [
        renderSuitSymbols(
            result.inherentSuits,
            {
                sourceLabel:
                result.source.label
            }
        ),

        renderSuitSymbols(
            result.situationalSuits,
            {
                sourceLabel:
                    "Situational modifier"
            }
        ),

        renderSuitSymbols(
            cardSuit,
            {
                sourceLabel:
                card.name
            }
        )
    ].join("");

    const tnSuitsHtml =
        renderSuitSymbols(
            result.tnSuits,
            {
                requiredByTn: true
            }
        );

    const declaredTriggerHtml =
        renderDeclaredTrigger(
            result.declaredTrigger
        );

    const otherCards =
        result.unselectedFateCards ?? [];

    const otherCardNames =
        otherCards
            .map((otherCard) =>
                otherCard.name
            )
            .join(", ");

    const stackTooltip =
        otherCards.length > 0
            ? `Selected: ${card.name}. Other flipped cards: ${otherCardNames}`
            : `Selected: ${card.name}`;

    const stackClass =
        otherCards.length === 0
            ? ""
            : otherCards.length === 1
                ? "ttb-conflict-card-stack--one"
                : "ttb-conflict-card-stack--many";

    const tnValueHtml = result.hasNumericTn
        ? `
        <span class="ttb-conflict-number__value">
            ${result.tn}
        </span>
    `
        : "";

    const tnHtml = hasTarget
        ? `
            <div class="ttb-conflict-number-row">
                <span class="ttb-conflict-number-label">
                    TN
                </span>

                <span class="ttb-conflict-number">
                    ${tnValueHtml}
                
                    <span class="ttb-conflict-suits">
                        ${tnSuitsHtml}
                    </span>
                </span>
            </div>
        `
        : "";

    return `
        <div class="ttb-chat-card ttb-conflict-result">
            <h3 class="ttb-conflict-title">
                ${escapeChat(result.source.label)}
            </h3>

            <div class="ttb-conflict-main">
                <div class="ttb-conflict-selected">
                    <span class="ttb-conflict-selected__label">
                        Selected
                    </span>

                    <div
                        class="ttb-conflict-card-stack ${stackClass}"
                        data-tooltip="${escapeChat(stackTooltip)}"
                    >
                        <img
                            class="ttb-conflict-selected__card"
                            src="${escapeChat(card.img)}"
                            alt="${escapeChat(card.name)}"
                        >

                        ${otherCards.length > 0
        ? `
                                <span class="ttb-conflict-stack-count">
                                    +${otherCards.length}
                                </span>
                            `
        : ""
    }

                        ${card.isCheat
        ? `
                                <span class="ttb-conflict-cheat">
                                    Cheated
                                </span>
                            `
        : ""
    }
                    </div>
                </div>

                <div class="ttb-conflict-summary">
                    <div class="ttb-conflict-number-row">
                        <span class="ttb-conflict-number-label">
                            Result
                        </span>

                        <strong
                            class="ttb-conflict-number ttb-conflict-number--result"
                            data-tooltip="${escapeChat(
        calculationTooltip
    )}"
                        >
                            <span class="ttb-conflict-number__value">
                                ${result.total}
                            </span>
                        
                            <span class="ttb-conflict-suits">
                                ${resultSuitsHtml}
                            </span>
                        </strong>
                    </div>

                    ${tnHtml}

                    <div
                        class="ttb-conflict-outcome ttb-conflict-outcome--${outcomeClass}"
                        data-tooltip="${escapeChat(outcomeTooltip)}"
                    >
                        <strong>${outcome}</strong>

                        ${hasTarget
        ? `
                                <small>
                                    ${degreeText}
                                </small>
                            `
        : ""
    }
                    </div>
                </div>
            </div>

            ${declaredTriggerHtml}
        </div>
    `;
}

export async function resolveActiveConflict({
                                                chat = true
                                            } = {}) {
    requireGm();

    const conflict = getActiveConflict();

    if (!conflict) {
        throw new Error("No active conflict exists.");
    }

    const result = getActiveConflictResult();
    const actor = await fromUuid(conflict.actorUuid);

    if (!actor) {
        throw new Error(
            `Conflict actor could not be found: ${conflict.actorUuid}`
        );
    }

    if (conflict.source?.type === "initiative") {
        const encounter = game.combats.active;
        const entry = encounter?.combatants.find(
            candidate => candidate.uuid === conflict.source.id
        );

        if (!entry || entry.actor?.uuid !== conflict.actorUuid) {
            throw new Error(
                "The Initiative target is no longer in the active encounter. " +
                "No tracker value was changed. Ask the GM to clear this conflict."
            );
        }

        if (entry.initiative !== result.total) {
            await encounter.setInitiative(entry.id, result.total);
        }
    }

    let chatMessage = game.messages.find((message) => {
        return (
            message.getFlag(SYSTEM_ID, "type") ===
            "activeConflictResult" &&
            message.getFlag(SYSTEM_ID, "conflictId") ===
            conflict.id
        );
    }) ?? null;

    /*
     * Create the result before moving cards. If card movement later
     * fails, retrying will reuse this message instead of duplicating it.
     */
    if (chat && !chatMessage) {
        chatMessage = await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({actor}),
            content: renderActiveConflictResult(
                result,
                actor
            ),
            flags: {
                [SYSTEM_ID]: {
                    type: "activeConflictResult",
                    conflictId: conflict.id,
                    result
                }
            }
        });
    }

    const moved = await resolveCurrentConflict({
        chat: false,
        clearStructuredState: false
    });

    const pile = getConflictPile();

    if (pile.cards.size > 0) {
        throw new Error(
            "Not all conflict cards could be moved to their discard piles."
        );
    }

    await clearActiveConflictState({
        expectedId: conflict.id
    });

    return {
        result,
        moved,
        chatMessageId: chatMessage?.id ?? null
    };
}