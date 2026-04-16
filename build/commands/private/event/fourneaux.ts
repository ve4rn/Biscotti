import { CommandBuilder } from "../../../config/CommandBuilder.js";
import {
    PermissionFlagsBits,
    MessageFlags,
    SeparatorSpacingSize,
    ButtonStyle,
    ButtonBuilder,
    ButtonInteraction,
} from "discord.js";
import { BiscottiBuilder } from "../../../config/BiscottiBuilder.js";
import { isUserInDb, Emojis, tryDebitSugar, blocksOf15m } from "../../../utils/main.js";
import { OvenSlot, OvenSlotState } from "@prisma/client";
import { prisma } from "../../../config/Prisma.js";
import { updateHouseOven } from "./maison.js";
import { formatDiscordRelativeTime } from "../../../utils/time.js";

type RecipeName =
    | "cookie"
    | "yule_log"
    | "choco_yule_log"
    | "foie_gras"
    | "magret"
    | "duck_confit"
    | "ancient_nougat"
    | "divine_yule_log"
    | "snowy_truffle";

function getDisplayRecipeName(name: RecipeName): string {
    switch (name) {
        case "magret":
            return "Magret de Canard";
        case "foie_gras":
            return "Foie Gras";
        case "choco_yule_log":
            return "Bûche au Chocolat";
        case "yule_log":
            return "Bûche de Noël";
        case "cookie":
            return "Cookie Fondant";
        case "duck_confit":
            return "Confit de Canard";
        case "ancient_nougat":
            return "Ancien nougat";
        case "divine_yule_log":
            return "Bûche Divine";
        case "snowy_truffle":
            return "Truffe enneigée";
    }
}

function getOvenBodyText(oven: OvenSlot): string {
    const title = `### Four n°${oven.index}`;
    const effState = getEffectiveOvenState(oven);
    if (effState === "IDLE") {
        return `${title}\n_Les lutins vont finir par partir à force de ne pas travailler, lance vite une \`/preparation\` !_`;
    }
    if (effState === "COOKING") {
        return `${title}\nPrépare **${getDisplayRecipeName(oven.recipeName as RecipeName)}**\nTemps restant ${formatDiscordRelativeTime(oven.finishesAt!)}`;
    }
    if (effState === "READY") {
        return `${title}\nA terminé de préparer **${getDisplayRecipeName(oven.recipeName as RecipeName)}** ! Récupère-ça vite !`;
    }
    return `${title}\n_Etat inconnu... Les lutins sont un peu perdus._`;
}

function getOvenButtonLabel(oven: OvenSlot): string {
    const state = getEffectiveOvenState(oven);
    if (state === "IDLE") return "Inactif";
    if (state === "COOKING") {
        const remainingMs = oven.finishesAt ? oven.finishesAt.getTime() - Date.now() : 0;
        const price = blocksOf15m(remainingMs);
        return `Finir (${price})`;
    };
    if (state === "READY") return "Prendre";
    return "Indisponible";
}

function getOvenButtonId(oven: OvenSlot): string {
    const state = getEffectiveOvenState(oven);
    if (!oven.unlocked) return `oven:unlock:${oven.index}:${oven.index === 2 ? "8" : "16"}`;
    if (state === "IDLE") return `oven:idle:${oven.index}`;
    if (state === "COOKING") {
        const remainingMs = oven.finishesAt ? oven.finishesAt.getTime() - Date.now() : 0;
        const price = blocksOf15m(remainingMs);
        return `oven:cooking:${oven.index}:${price}`;
    };
    if (state === "READY") return `oven:claim:${oven.index}`;
    return `oven:unavailable:${oven.index}`;
}
function getOvenButtonStyle(oven: OvenSlot): ButtonStyle {
    const state = getEffectiveOvenState(oven);
    if (state === "READY") return ButtonStyle.Success;
    return ButtonStyle.Secondary;
}
export function getEffectiveOvenState(oven: { state: OvenSlotState; finishesAt: Date | null }): OvenSlotState {
    if (oven.state === "COOKING" && oven.finishesAt && oven.finishesAt.getTime() <= Date.now()) {
        return "READY";
    }
    return oven.state;
}
type UserInfoCacheEntry = {
    inDb: boolean;
    expiresAt: number;
    ovens: OvenSlot[];
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const userInfoCache: Map<string, UserInfoCacheEntry> = new Map();
async function getCachedUserInfo(userId: string): Promise<UserInfoCacheEntry | null> {
    const entry = userInfoCache.get(userId);
    if (entry && entry.expiresAt > Date.now()) {
        return entry;
    }

    const inDb = await isUserInDb(userId);
    const ovens = await prisma.ovenSlot.findMany({
        where: { userId },
        orderBy: { index: "asc" },
    });
    const newEntry: UserInfoCacheEntry = {
        inDb,
        expiresAt: Date.now() + CACHE_TTL_MS,
        ovens
    };
    userInfoCache.set(userId, newEntry);
    return newEntry;
}

function getLiveCacheEntry(userId: string): UserInfoCacheEntry | null {
    const entry = userInfoCache.get(userId);
    if (!entry) return null;

    if (entry.expiresAt <= Date.now()) {
        userInfoCache.delete(userId);
        return null;
    }

    return entry;
}

export function updateCachedUserOvens(
    userId: string,
    ovenIndex: number,
    ovenData: Partial<OvenSlot>
) {
    const entry = getLiveCacheEntry(userId);
    if (!entry) return;

    const oven = entry.ovens.find((ov) => ov.index === ovenIndex);
    if (!oven) return;

    Object.assign(oven, ovenData);
}

async function ovenUnlocked(userId: string, ovenIndex: number, price: number) {
    const entry = userInfoCache.get(userId);

    if (entry) {
        const oven = entry.ovens.find((ov) => ov.index === ovenIndex);
        if (oven) {
            oven.unlocked = true;
        }
    }

    await prisma.$transaction(async (tx) => {

        await tx.ovenSlot.update({
            where: { userId_index: { userId, index: ovenIndex } },
            data: { unlocked: true },
        });
        await tx.purchase.create({
            data: {
                userId,
                itemName: `Slot de four (${ovenIndex})`,
                pricePaid: price,
                qty: 1
            },
        });
    });
}
type OvenClaimResult = {
    success: boolean;
    useMitt: boolean;
}
async function ovenClaimed(userId: string, ovenIndex: number): Promise<OvenClaimResult> {
    const userCtx = await getCachedUserInfo(userId);
    if (!userCtx) return { success: false, useMitt: false };

    const oven = userCtx.ovens.find((ov) => ov.index === ovenIndex);
    const recipeName = oven?.recipeName as RecipeName | null;
    if (!oven || !recipeName || getEffectiveOvenState(oven) === "IDLE") return { success: false, useMitt: false };
    const hasMittEffect = await useMitt(userId);
    const nbRecipes = hasMittEffect ? 2 : 1;
    await prisma.$transaction(async (tx) => {
        await tx.item.upsert({
            where: { userId_name: { userId, name: recipeName } },
            create: { userId, name: recipeName, quantity: nbRecipes },
            update: { quantity: { increment: nbRecipes } },
        });

        await tx.ovenSlot.update({
            where: { userId_index: { userId, index: ovenIndex } },
            data: { state: "IDLE", recipeName: null, finishesAt: null },
        });
    });

    oven.state = "IDLE";
    oven.recipeName = null;
    oven.finishesAt = null;
    updateHouseOven(userId, ovenIndex, { state: "IDLE", recipeName: null, startedAt: null, finishesAt: null });
    return { success: true, useMitt: hasMittEffect };
}
const mittCache = new Map<
    string,
    { hasMitt: boolean; expiresAt: number | null }
>();

const NEGATIVE_TTL_MS = 600_000;

export async function useMitt(userId: string): Promise<boolean> {
    const now = Date.now();
    const cached = mittCache.get(userId);

    if (cached && (cached.expiresAt === null || cached.expiresAt > now)) {
        if (!cached.hasMitt) {
            return false;
        }
        return Math.random() <= 0.15;
    }

    const mittItem = await prisma.item.findUnique({
        where: { userId_name: { userId, name: "mitt" } },
        select: { quantity: true },
    });

    const hasMitt = !!mittItem && mittItem.quantity > 0;

    if (hasMitt) {
        mittCache.set(userId, { hasMitt: true, expiresAt: null });
        return Math.random() <= 0.15;
    } else {
        mittCache.set(userId, {
            hasMitt: false,
            expiresAt: now + NEGATIVE_TTL_MS,
        });
        return false;
    }
}


export async function autoClaimIfMagicSpatula(userId: string) {
    const [items, ovens] = await Promise.all([
        prisma.item.findMany({ where: { userId, name: "magic_spatula" } }),
        prisma.ovenSlot.findMany({
            where: { userId },
        }),
    ]);

    const hasSpatula = items.some(i => i.quantity > 0);
    if (!hasSpatula) return;
    const readyOvens = ovens.filter(o => getEffectiveOvenState(o) === "READY");
    for (const oven of readyOvens) {
        await ovenClaimed(userId, oven.index);
    }
}

export async function onSkipCookingButton(interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith("oven:cooking:")) return;

    const parts = interaction.customId.split(":");
    const ovenIndex = parseInt(parts[2], 10);
    const price = parseInt(parts[3], 10);
    const userCtx = await getCachedUserInfo(interaction.user.id) as UserInfoCacheEntry;
    const oven = userCtx.ovens.find((ov) => ov.index === ovenIndex && ov.unlocked);
    if (!oven) {
        return interaction.reply({
            content: `Il semblerait que ce four ne soit pas débloqué... refait \`/fourneaux\` pour essayer de nouveau ! ${Emojis.Snowflake}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    const debitSuccess = await tryDebitSugar(interaction.user.id, price);
    if (!debitSuccess) {
        return interaction.reply({
            content: `Il semblerait que tu n'aies pas assez de sucre d'orge pour passer la cuisson... Tu as besoin de **${price}**${Emojis.Sugar} pour cela. ${Emojis.Butter}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    const recipeRawName = oven.recipeName as RecipeName;
    const recipeDisplayName = getDisplayRecipeName(recipeRawName);
    const claimed = await ovenClaimed(interaction.user.id, ovenIndex);
    if (!claimed.success) {
        return interaction.reply({
            content: `Il semblerait que ce four ne soit pas en cours de cuisson... refait \`/fourneaux\` pour essayer de nouveau ! ${Emojis.Snowflake}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    updateHouseOven(interaction.user.id, ovenIndex, { state: "IDLE", recipeName: null, startedAt: null, finishesAt: null });
    if (claimed.useMitt) {
        return interaction.reply({
            content: `Félicitations ! Tu as doublé ta préparation **${recipeDisplayName}** en utilisant les **gants de cuisine enchantés** ! Les lutins sont prêts pour la prochaine fournée ! ${Emojis.Mitt}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    return interaction.reply({
        content: `Félicitations ! Tu as récupéré ta préparation **${recipeDisplayName}** en payant **${price}**${Emojis.Sugar} ! Les lutins sont prêts pour la prochaine fournée ! ${Emojis.Gift}`,
        flags: MessageFlags.Ephemeral,
    });
}
export async function onClaimOvenButton(interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith("oven:claim:")) return;

    const parts = interaction.customId.split(":");
    const ovenIndex = parseInt(parts[2], 10);
    const userCtx = await getCachedUserInfo(interaction.user.id);

    if (!userCtx) {
        return interaction.reply({
            content: `Hmm... les lutins me jouent des tours, je n'arrive pas à retrouver ton profil... refait \`/fourneaux\` pour essayer de nouveau ! ${Emojis.Snowflake}`,
            flags: MessageFlags.Ephemeral,
        });
    }

    const oven = userCtx.ovens.find((ov) => ov.index === ovenIndex && ov.unlocked);
    if (!oven) {
        return interaction.reply({
            content: `Il semblerait que ce four ne soit pas débloqué... refait \`/fourneaux\` pour essayer de nouveau ! ${Emojis.Snowflake}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    const recipeName = oven.recipeName as RecipeName | null;
    const displayRecipeName = getDisplayRecipeName(recipeName!);
    const claimed = await ovenClaimed(interaction.user.id, ovenIndex);
    if (!claimed.success) {
        return interaction.reply({
            content: `Il semblerait que ce four ne soit pas en cours de cuisson... refait \`/fourneaux\` pour essayer de nouveau ! ${Emojis.Snowflake}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    updateHouseOven(interaction.user.id, ovenIndex, { state: "IDLE", recipeName: null, startedAt: null, finishesAt: null });
    if (claimed.useMitt) {
        return interaction.reply({
            content: `Félicitations ! Tu as doublé ta préparation **${displayRecipeName}** en utilisant les **gants de cuisine enchantés** ! Les lutins sont prêts pour la prochaine fournée ! ${Emojis.Mitt}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    return interaction.reply({
        content: `Félicitations ! Tu as récupéré ta préparation **${displayRecipeName}** ! Les lutins sont prêts pour la prochaine fournée ! ${Emojis.Gift}`,
        flags: MessageFlags.Ephemeral,
    });
}

export async function onUnlockOvenButton(interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith("oven:unlock:")) return;
    const parts = interaction.customId.split(":");
    const ovenIndex = parseInt(parts[2], 10);
    const price = parseInt(parts[3], 10);
    const userCtx = await getCachedUserInfo(interaction.user.id);
    if (!userCtx) {
        return interaction.reply({
            content: `Hmm... les lutins me jouent des tours, je n'arrive pas à retrouver ton profil... refait \`/fourneaux\` pour essayer de nouveau ! ${Emojis.Snowflake}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    const ovenIsAlreadyUnlocked = userCtx.ovens.some((ov) => ov.index === ovenIndex && ov.unlocked);
    if (ovenIsAlreadyUnlocked) {
        return interaction.reply({
            content: `Tu as été débité de... rien du tout, pourquoi vouloir débloquer un four déjà débloqué ? ${Emojis.Snowflake}`,
            flags: MessageFlags.Ephemeral,
        });
    }
    const debitSuccess = await tryDebitSugar(interaction.user.id, price);
    if (!debitSuccess) {
        return interaction.reply({
            content: `Il semblerait que tu n'aies pas assez de sucre d'orge pour débloquer ce four... Tu as besoin de **${price}**${Emojis.Sugar} pour le débloquer. ${Emojis.Butter}`,
            flags: MessageFlags.Ephemeral,
        });
    }

    await ovenUnlocked(interaction.user.id, ovenIndex, price);
    updateHouseOven(interaction.user.id, ovenIndex, { unlocked: true });
    return interaction.reply({
        content: `Félicitations ! Tu as débloqué le four n°${ovenIndex} pour **${price}**${Emojis.Sugar} ! Les lutins sont impatients de s'y mettre au travail ! ${Emojis.Gift}`,
        flags: MessageFlags.Ephemeral,
    });
}
export default CommandBuilder(
    {
        name: "fourneaux",
        description: "Affiche tes fourneaux",
        permissions: [PermissionFlagsBits.SendMessages],
        cooldown: 15,
    },
    async (interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const userId = interaction.user.id;
        await autoClaimIfMagicSpatula(userId);
        const userCtx = await getCachedUserInfo(userId);
        if (!userCtx || !userCtx.inDb) {
            return interaction.editReply({
                content: `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore de profil... Et si tu en créais un avec la commande \`/maison\` ? ${Emojis.Snowflake}`,
            });
        }
        const ovens = userCtx.ovens;

        const unlockedOvens = ovens.filter((ov) => ov.unlocked);
        const unlockedCount = unlockedOvens.length;

        const effectiveStates = unlockedOvens.map(ov => ({
            oven: ov,
            state: getEffectiveOvenState(ov),
        }));
        const unlockedIdleCount = effectiveStates.filter(e => e.state === "IDLE").length;
        const unlockedReadyCount = effectiveStates.filter(e => e.state === "READY").length;
        const unlockedCookingCount = effectiveStates.filter(e => e.state === "COOKING").length;


        const allOvensAreIdle =
            unlockedCount > 0 && unlockedIdleCount === unlockedCount;
        const allOvensAreReady =
            unlockedCount > 0 && unlockedReadyCount === unlockedCount;
        const atLeastOneOvenIsCooking = unlockedCookingCount > 0;

        let displayMessage: string;

        if (allOvensAreIdle) {
            displayMessage = `Hé ${interaction.user} ${Emojis.Gift}\nTous tes petits fours sont vides et ils s'ennuient...\nIls n'attendent qu'une chose : **que tu leur confies une délicieuse recette** !`;
        } else if (allOvensAreReady) {
            displayMessage = `Hé ${interaction.user} ${Emojis.Snowflake}\nLes lutins agitent leurs spatules : **tout est prêt** dans tes fours ! ${Emojis.ChocoYuleLog}\nÇa sent bon jusqu'ici... Viens vite récupérer tes desserts avant qu'un renne gourmand ne les repère !`;
        } else if (atLeastOneOvenIsCooking) {
            displayMessage = `Hé ${interaction.user} ${Emojis.YuleLog}\nTes petits fours sont en pleine cuisson ! 🔥\nLes lutins s'affairent autour des fours pour que tout soit prêt à temps... Patience, ça va être délicieux !`;
        } else {
            displayMessage = `Hé ${interaction.user} ${Emojis.Butter}\nJ'ai reçu un message du Père Noël, il me dit que tu vas être en retard pour préparer tes recettes à temps !`;
        }

        const panel = new BiscottiBuilder()
            .addTextDisplayComponents((td) => td.setContent("### Tes fourneaux"))
            .addSectionComponents((sc) =>
                sc
                    .setThumbnailAccessory((tm) =>
                        tm
                            .setURL(
                                "https://media.discordapp.net/attachments/1436515410379018414/1439606460735684710/four.png?ex=691b217e&is=6919cffe&hm=4cba95192646428302cfd2890aeaddef56eaba299a608ad2b75ddc5f8a6d1f66&=&format=png&quality=lossless",
                            )
                            .setDescription("Un petit four de Noël décoré"),
                    )
                    .addTextDisplayComponents((td) => td.setContent(displayMessage)),
            )
            .addSeparatorComponents((sp) =>
                sp.setDivider(true).setSpacing(SeparatorSpacingSize.Large),
            );

        for (const oven of ovens) {
            const button = new ButtonBuilder()
                .setCustomId(
                    getOvenButtonId(oven),
                )
                .setLabel(getOvenButtonLabel(oven))
                .setStyle(getOvenButtonStyle(oven))
                .setDisabled(getEffectiveOvenState(oven) === "IDLE")
            if (getEffectiveOvenState(oven) === "COOKING") {
                button.setEmoji({ name: "sugar", id: "1439208171905220608" });
            }
            if (oven.unlocked) {
                panel.addSectionComponents((sc) =>
                    sc
                        .addTextDisplayComponents((td) =>
                            td.setContent(getOvenBodyText(oven)),
                        )
                        .setButtonAccessory((btn) =>
                            button
                        ),
                );
            } else {
                panel.addSectionComponents((sc) =>
                    sc
                        .addTextDisplayComponents((td) =>
                            td.setContent(
                                `### Four n°${oven.index}\n_Il semblerait que tu n'aies pas encore débloqué ce four ! Pour le débloquer, achète le !_`,
                            ),
                        )
                        .setButtonAccessory((btn) =>
                            new ButtonBuilder()
                                .setCustomId(
                                    getOvenButtonId(oven),
                                )
                                .setLabel(`Débloquer (${oven.index === 2 ? "8" : "16"})`)
                                .setEmoji({
                                    name: "barley_sugar",
                                    id: "1439208171905220608",
                                })
                                .setStyle(ButtonStyle.Primary),
                        ),
                );
            }
        }

        return interaction.editReply({
            components: [panel],
            flags: MessageFlags.IsComponentsV2,
        });
    },
);
