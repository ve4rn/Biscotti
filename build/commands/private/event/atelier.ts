import { CommandBuilder } from "../../../config/CommandBuilder.js";
import {
    PermissionFlagsBits,
    MessageFlags,
    SeparatorSpacingSize,
    ButtonStyle,
    ButtonInteraction,
    ButtonBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuInteraction
} from "discord.js";
import { BiscottiBuilder } from "../../../config/BiscottiBuilder.js";
import { isUserInDb, Emojis, applyXpGainOnce, xpRequiredForLevel, retryDbWithTimeout } from "../../../utils/main.js";
import { getFranceDayAnchorUTC } from "../../../utils/avent.js";
import { ensureContributionMessage } from "../../../utils/contribution.js";
import { prisma } from "../../../config/Prisma.js";
import { Item } from "@prisma/client";
import {
    CuisineItemName,
    DessertId,
    DESSERT_ITEM_NAMES,
    DESSERT_RECIPES,
    getCuisineItemDisplayName,
} from "../../../data/cuisine.js";

const CONTRIBUTION_CHANNEL_ID = "1444813168697151568";

function getItemDisplayName(itemName: CuisineItemName): string {
    return getCuisineItemDisplayName(itemName);
}

function displayItem(item: Item): string {
    const displayName = getItemDisplayName(item.name as CuisineItemName);
    return `- ${displayName} x${item.quantity}`;
}

type UserInfoCacheEntry = {
    items: Item[];
};

const CACHE_TTL_MS = 3 * 60 * 1000;
const userInfoCache: Map<string, UserInfoCacheEntry> = new Map();
type InventoryCacheEntry = {
    items: Item[];
    expiresAt: number;
};

const INVENTORY_CACHE_TTL_MS = 60 * 1000;
const inventoryCache: Map<string, InventoryCacheEntry> = new Map();

function createUserPanel(userId: string): BiscottiBuilder {
    const entry = userInfoCache.get(userId);
    const hasSelection = entry && entry.items.length > 0;
    const selectionText = hasSelection ?
        entry.items.map(item => displayItem(item)).join('\n') :
        "_Aucune préparation sélectionnée pour le moment..._";

    const displayIntro =
        `Bienvenue dans ton **atelier**, <@${userId}> ! ${Emojis.Snowflake}\n` +
        `Ici, tu peux transformer tes délicieuses préparations en **XP** ou en **PN**.\n` +
        `Choisis soigneusement ce que tu veux garder pour toi... et ce que tu veux offrir aux lutins et au vieux barbu ${Emojis.Cookie}`;

    const panel = new BiscottiBuilder()
        .addTextDisplayComponents(td =>
            td.setContent("## Atelier des préparations")
        )
        .addSeparatorComponents(sp =>
            sp.setDivider(true).setSpacing(SeparatorSpacingSize.Large)
        )
        .addTextDisplayComponents(td =>
            td.setContent(displayIntro)
        )
        .addSeparatorComponents(sp =>
            sp.setDivider(false).setSpacing(SeparatorSpacingSize.Small)
        )
        .addTextDisplayComponents(td =>
            td.setContent(
                [
                    "### Sélection actuelle",
                    selectionText,
                    "",
                    hasSelection
                        ? `Tu peux maintenant **consommer** ces préparations pour gagner de l'**XP**, ou des **PN** pour obtenir des points Noël ${Emojis.Snowflake}.`
                        : `Commence par choisir quelles préparations tu veux transformer ${Emojis.Gift}`
                ].join("\n")
            )
        )
        .addSeparatorComponents(sp =>
            sp.setDivider(false).setSpacing(SeparatorSpacingSize.Small)
        )
        .addSectionComponents(sc =>
            sc.addTextDisplayComponents(td =>
                td.setContent(
                    [
                        "### Sélectionner des préparations",
                        "Choisis les préparations que tu veux envoyer dans ta sélection actuelle.",
                        "",
                        "_Tu peux ajouter plusieurs recettes à la fois, mais chaque préparation sera comptée en quantité `x1` par transformation._"
                    ].join("\n")
                )
            )
                .setButtonAccessory(btn =>
                    btn.setCustomId("atelier_select_recipes").setLabel("Sélectionner").setStyle(ButtonStyle.Primary)
                )
        )
        .addSeparatorComponents(sp =>
            sp.setDivider(true).setSpacing(SeparatorSpacingSize.Small)
        )
        .addActionRowComponents(
            ar => ar.addComponents(
                new ButtonBuilder()
                    .setCustomId("atelier_consume_xp").setLabel("Consommer (XP)").setStyle(ButtonStyle.Success),
                new ButtonBuilder()
                    .setCustomId("atelier_consume_pn").setLabel("Donner (PN)").setStyle(ButtonStyle.Danger)
            )
        )
        .addMediaGalleryComponents(
            mg => mg.addItems(
                img => img.setURL("https://media.discordapp.net/attachments/1436515410379018414/1441194679373791338/atelier.png?ex=6920e8a3&is=691f9723&hm=751c4488a00593f4512656bec935b09dc34ded2a73a6d71277b074fac5eb5f90&=&format=png&quality=lossless&width=1376&height=917")
            )
        )
    return panel;
}
export async function onButtonConsume(interaction: ButtonInteraction) {
    if (!["atelier_consume_xp", "atelier_consume_pn"].includes(interaction.customId)) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const userId = interaction.user.id;
    const entry = userInfoCache.get(userId);

    if (!entry || entry.items.length === 0) {
        return interaction.editReply({
            content: `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore sélectionné de préparations à transformer... Va dans ton atelier et choisis des recettes à transformer ! ${Emojis.Snowflake}`,
        });
    }

    const isXp = interaction.customId === "atelier_consume_xp";

    try {
        const result = await prisma.$transaction(async (tx) => {
            const selectedNames = [...new Set(entry.items.map(i => i.name as DessertId))];

            const dbItems = await tx.item.findMany({
                where: {
                    userId,
                    name: { in: selectedNames },
                },
                select: {
                    name: true,
                    quantity: true,
                },
            });
            
            const consumableNames = dbItems
                .filter(it => it.quantity >= 1)
                .map(it => it.name as DessertId);

            if (consumableNames.length === 0) {
                return { totalXp: 0, consumed: false };
            }

            const consumableSet = new Set(consumableNames);
            let totalXp = 0;
            for (const item of entry.items) {
                if (!consumableSet.has(item.name as DessertId)) continue;
                const dessert = DESSERT_RECIPES.find(d => d.id === item.name);
                if (!dessert) continue;
                totalXp += dessert.xp;
            }

            if (totalXp === 0) {
                return { totalXp: 0, consumed: false };
            }

            await tx.item.updateMany({
                where: {
                    userId,
                    name: { in: consumableNames },
                    quantity: { gte: 1 },
                },
                data: { quantity: { decrement: 1 } },
            });

            await tx.item.deleteMany({
                where: {
                    userId,
                    name: { in: consumableNames },
                    quantity: { equals: 0 },
                }
            });

            if (isXp) {
                const userXp = await tx.userXp.findUnique({ where: { userId } });
                if (!userXp) throw new Error("NO_USER_XP_RECORD");

                const newUserXp = applyXpGainOnce(userXp.xp, userXp.level, totalXp);
                await tx.userXp.update({
                    where: { userId },
                    data: {
                        xp: newUserXp.xp,
                        level: newUserXp.level,
                        max: xpRequiredForLevel(newUserXp.level),
                    }
                });
            } else {
                const dayAnchor = getFranceDayAnchorUTC(new Date());
                const existing = await tx.pnContribution.findFirst({
                    where: { userId, day: dayAnchor },
                });
                if (existing) {
                    await tx.pnContribution.update({
                        where: { id: existing.id },
                        data: { amountPN: { increment: totalXp } },
                    });
                } else {
                    await tx.pnContribution.create({
                        data: { userId, day: dayAnchor, amountPN: totalXp },
                    });
                }
            }

            return { totalXp, consumed: true };
        });

        if (!result.consumed || result.totalXp === 0) {
            return interaction.editReply({
                content: `Les lutins t'annoncent que tu n'as plus assez de préparations correspondantes en réserve... Vérifie ton inventaire avant de retenter ${Emojis.Snowflake}\n-# Tu n'as pas été débité.`,
            });
        }

        await interaction.editReply({
            content: `Tu as transformé tes préparations et gagné **${result.totalXp} ${isXp ? "XP" : "PN"}** ! ${Emojis.Santa}`,
        });
        await retryDbWithTimeout(async () => await ensureContributionMessage(interaction.client, CONTRIBUTION_CHANNEL_ID));

    } catch (e: any) {
        console.error(`Erreur dans l'atelier de ${userId}`, e);
        if (e.message === "NO_USER_XP_RECORD") {
            return interaction.editReply({
                content: `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore de profil XP... Crée ton profil avec la commande \`/maison\` avant de transformer tes préparations ! ${Emojis.Snowflake}\n-# Tu n'as pas été débité de tes préparations.`,
            });
        }
        return interaction.editReply({
            content: `Une erreur est survenue lors de la transformation de tes préparations... Réessaie plus tard ? ${Emojis.Snowflake}\n-# Tu n'as pas été débité de tes préparations.`,
        });
    }

    inventoryCache.delete(userId);
    userInfoCache.delete(userId);
}

export async function onButtonOpenSelection(interaction: ButtonInteraction) {
    if (interaction.customId !== "atelier_select_recipes") return;

    const userId = interaction.user.id;

    const cached = inventoryCache.get(userId);
    let items: Item[];

    if (cached && cached.expiresAt > Date.now()) {
        items = cached.items;
    } else {
        items = await prisma.item.findMany({
            where: {
                userId,
                name: {
                    in: DESSERT_ITEM_NAMES
                }
            }
        });

        inventoryCache.set(userId, {
            items,
            expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
        });

        setTimeout(() => {
            const entry = inventoryCache.get(userId);
            if (entry && entry.expiresAt <= Date.now()) {
                inventoryCache.delete(userId);
            }
        }, INVENTORY_CACHE_TTL_MS + 1000);
    }

    const menu = new StringSelectMenuBuilder()
        .setCustomId("atelier_recipe_selection")
        .setPlaceholder(
            items.length > 0
                ? "Sélectionner des préparations..."
                : "— Aucune préparation disponible —"
        );

    if (items.length === 0) {
        menu
            .setDisabled(true)
            .setMinValues(1)
            .setMaxValues(1)
            .addOptions({
                label: "Aucune préparation disponible",
                description: "Tu n'as pas encore de préparations à sélectionner...",
                value: "none",
            });
    } else {
        menu
            .setMinValues(1)
            .setMaxValues(Math.min(items.length, 5));

        items.forEach(item => {
            const displayName = getItemDisplayName(item.name as CuisineItemName);
            menu.addOptions({
                label: `${displayName} x${item.quantity}`,
                description: `Ajouter 1 unité de cette préparation à la sélection`,
                value: item.name,
            });
        });
    }


    const actionRow = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
    const selection = new BiscottiBuilder()
        .addTextDisplayComponents(td =>
            td.setContent("### Sélectionner des préparations à transformer")
        )
        .addSeparatorComponents(sp =>
            sp.setDivider(true).setSpacing(SeparatorSpacingSize.Large)
        )
        .addActionRowComponents(actionRow);

    await interaction.update({
        components: [selection],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
}

export async function onSelectRecipes(interaction: StringSelectMenuInteraction) {
    if (interaction.customId !== "atelier_recipe_selection") return;
    const userId = interaction.user.id;
    const selectedItems = interaction.values;
    userInfoCache.set(userId, {
        items: selectedItems.map((name, i) => ({
            name: name,
            quantity: 1,
            userId,
            expiresAt: null,
            createdAt: new Date(),
            id: i.toString()
        }) as Item),
    });
    setTimeout(() => userInfoCache.delete(userId), CACHE_TTL_MS);
    const panel = createUserPanel(userId);
    await interaction.update({
        components: [panel],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
}
export default CommandBuilder(
    {
        name: "atelier",
        description: "Gérer tes recettes préparées",
        permissions: [PermissionFlagsBits.SendMessages],
        cooldown: 30
    },
    async (interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const userId = interaction.user.id;
        const inDb = await isUserInDb(userId);
        if (!inDb) {
            return interaction.editReply({
                content: `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore de profil... Et si tu en créais un avec la commande \`/maison\` ? ${Emojis.Snowflake}`,
            });
        }
        const handlePanel = createUserPanel(interaction.user.id);
        await interaction.editReply({
            components: [handlePanel],
            flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
        });
    }
)
