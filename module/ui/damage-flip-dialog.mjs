import {
    calculateDamageFlipModifier,
    calculateDamageAccuracyModifier,
    getAttackDamageTrack
} from "../cards/active-conflict.mjs";

const { DialogV2 } = foundry.applications.api;

function formatFlipModifier(value) {
    if (value === 0) return "Straight";

    const symbol = value > 0 ? "+" : "−";

    return symbol.repeat(Math.abs(value));
}

export async function openDamageFlipDialog({
                                               label,
                                               damageTrack,
                                               accuracyFlipModifier = 0,
                                               inherentFlipModifier = 0
                                           }) {
    let situationalFlipModifier = 0;

    const getFinalModifier = () =>
        calculateDamageFlipModifier({
            accuracy: accuracyFlipModifier,
            inherent: inherentFlipModifier,
            situational: situationalFlipModifier
        });

    const content = `
        <div class="ttb-damage-dialog">

            <div class="ttb-damage-dialog__header">
                <strong>
                    ${foundry.utils.escapeHTML(label)}
                </strong>

                <span title="Weak / Moderate / Severe">
                    ${damageTrack.weak} /
                    ${damageTrack.moderate} /
                    ${damageTrack.severe}
                </span>
            </div>

            <div class="ttb-damage-dialog__modifiers">

                <span>Accuracy</span>
                <span>
                    ${formatFlipModifier(accuracyFlipModifier)}
                </span>

                <span>Inherent</span>
                <span>
                    ${formatFlipModifier(inherentFlipModifier)}
                </span>

                <span>Situational</span>

                <div class="ttb-skill-test-flip-control">
                    <button
                        type="button"
                        data-flip-delta="-1"
                        aria-label="Add negative flip"
                    >
                        −
                    </button>

                    <button
                        type="button"
                        data-reset-flip
                        title="Reset situational modifier"
                    >
                        <span data-flip-display>
                            Straight
                        </span>
                    </button>

                    <button
                        type="button"
                        data-flip-delta="1"
                        aria-label="Add positive flip"
                    >
                        +
                    </button>
                </div>

            </div>

            <div class="ttb-damage-dialog__total">
                <strong>Final Flip</strong>

                <strong data-final-flip>
                    ${formatFlipModifier(getFinalModifier())}
                </strong>
            </div>

        </div>
    `;

    return DialogV2.input({
        window: {
            title: "Damage Flip"
        },

        position: {
            width: 400
        },

        content,

        modal: true,
        rejectClose: false,

        render: (_event, dialog) => {
            const root = dialog.element;

            const display =
                root.querySelector("[data-flip-display]");

            const finalDisplay =
                root.querySelector("[data-final-flip]");

            const refresh = () => {
                display.textContent =
                    formatFlipModifier(
                        situationalFlipModifier
                    );

                finalDisplay.textContent =
                    formatFlipModifier(
                        getFinalModifier()
                    );
            };

            root.querySelectorAll("[data-flip-delta]")
                .forEach(button => {
                    button.addEventListener("click", () => {
                        const delta =
                            Number(button.dataset.flipDelta);

                        situationalFlipModifier += delta;

                        refresh();
                    });
                });

            root.querySelector("[data-reset-flip]")
                .addEventListener("click", () => {
                    situationalFlipModifier = 0;
                    refresh();
                });

            refresh();
        },

        ok: {
            label: "Flip Damage",
            icon: "fas fa-check",

            callback: () => ({
                accuracyFlipModifier,
                inherentFlipModifier,
                situationalFlipModifier
            })
        }
    });
}

export async function requestDamageFlip({
                                            actorUuid,
                                            attackId,
                                            accuracyFlipModifier = 0,
                                            inherentFlipModifier = 0
                                        }) {
    const actor = await fromUuid(actorUuid);

    if (!actor) {
        throw new Error("Damage actor could not be found.");
    }

    const damageTrack =
        await getAttackDamageTrack(actorUuid, attackId);

    const attack =
        actor.system.attacks[Number(attackId)];

    const label =
        attack.name?.trim() || "Attack";

    const options = await openDamageFlipDialog({
        label,
        damageTrack,
        accuracyFlipModifier,
        inherentFlipModifier
    });

    if (!options) return;

    return game.throughTheBreach
        .requestAndOpenActiveConflict({
            actorUuid,

            source: {
                type: "damage",
                id: String(attackId),
                label: `${label} — Damage`
            },

            accuracyFlipModifier:
            options.accuracyFlipModifier,

            inherentFlipModifier:
            options.inherentFlipModifier,

            situationalFlipModifier:
            options.situationalFlipModifier
        });
}

export function registerDamageChatHooks() {
    Hooks.on("renderChatMessageHTML", (message, html) => {
        const systemId = "through-the-breach";

        if (
            message.getFlag(systemId, "type") !==
            "activeConflictResult"
        ) {
            return;
        }

        const result = message.getFlag(systemId, "result");

        if (
            result?.source?.type !== "attack" ||
            result.success === false
        ) {
            return;
        }

        const actor = fromUuidSync(result.actorUuid);

        if (!actor?.isOwner) return;

        const container =
            html.querySelector(".ttb-conflict-result");

        if (!container) return;

        if (container.querySelector("[data-flip-damage]")) {
            return;
        }

        const accuracyFlipModifier =
            calculateDamageAccuracyModifier(
                result.difference
            );

        const button = document.createElement("button");

        button.type = "button";
        button.className = "ttb-chat-flip-damage";
        button.dataset.flipDamage = "";

        button.textContent = "Flip Damage";

        button.title =
            `Accuracy: ${formatFlipModifier(
                accuracyFlipModifier
            )}`;

        button.addEventListener("click", async event => {
            event.preventDefault();
            event.stopPropagation();

            button.disabled = true;

            try {
                await requestDamageFlip({
                    actorUuid: result.actorUuid,
                    attackId: result.source.id,
                    accuracyFlipModifier
                });
            } catch (error) {
                console.error(
                    "through-the-breach | Chat damage flip failed",
                    error
                );

                ui.notifications.error(error.message);
            } finally {
                button.disabled = false;
            }
        });

        container.append(button);
    });
}