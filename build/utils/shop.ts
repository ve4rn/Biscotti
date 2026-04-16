import { Client, TextChannel, ButtonStyle, ButtonBuilder, SectionBuilder, SeparatorSpacingSize, MessageFlags, ButtonInteraction } from "discord.js";
import { DailyShop, DailyShopItem } from "@prisma/client";
import { prisma } from "../config/Prisma.js";
import { BiscottiBuilder } from "../config/BiscottiBuilder.js";
import { Emojis, isUserInDb, tryDebitSugar, retryDbWithTimeout, addSugarDaily } from "./main.js";
import { getFranceDayAnchorUTC } from "./avent.js";
import { formatDiscordRelativeTime, getNextMidnightInFrance, isMidnightInFrance } from "./time.js";
import crypto from "crypto";
import { updateHouseSugar } from '../commands/private/event/maison.js';
import { addItemToCache } from '../commands/private/event/preparer.js';
import { addMalevolentMittToCache } from '../commands/private/event/chapardage.js';

const SHOP_MESSAGE_ID = "1444816110666125445";

type ShopItemKind = "inventory_item" | "unlock_oven";

type ShopItemCode =
    | "milk"
    | "egg"
    | "butter"
    | "chocolate"
    | "duck_liver"
    | "festive_recipe_book"
    | "frozen_hourglass"
    | "mitt"
    | "ancient_recipe_book"
    | "magic_spatula"
    | "garden_gnome"
    | "frozen_shield"
    | "malevolent_mitt";
enum RarityWeights {
    Common = 10,
    Uncommon = 5,
    Rare = 2,
    Epic = 1,
}
type ShopCatalogEntry = {
    code: ShopItemCode;
    label: string;
    emoji: string;
    basePrice: number;
    description: string;
    kind: ShopItemKind;
    limitPerUser: number;
    metadata?: Record<string, unknown>;
    stockPerDay: number | null;
    weight: RarityWeights
};

type ShopItemMetadata = {
    code?: ShopItemCode;
    order?: number;
};

function getShopItemMetadata(item: DailyShopItem): ShopItemMetadata {
    return (item.metadata ?? {}) as ShopItemMetadata;
}

export const SHOP_CATALOG: ShopCatalogEntry[] = [
    {
        code: "milk",
        label: "Lait frais",
        emoji: `${Emojis.Milk}`,
        basePrice: 2,
        description: "Indispensable pour la plupart des desserts de Noël.",
        kind: "inventory_item",
        metadata: { itemName: "milk" },
        limitPerUser: 10,
        stockPerDay: null,
        weight: RarityWeights.Common
    },
    {
        code: "frozen_shield",
        label: "Bouclier Givré",
        emoji: `${Emojis.FrozenShield}`,
        basePrice: 15,
        description: "Permet de se protéger contre les chapardages de sucreries (12h).",
        kind: "inventory_item",
        metadata: { itemName: "frozen_shield" },
        limitPerUser: 1,
        stockPerDay: 8,
        weight: RarityWeights.Common
    },
    {
        code: "egg",
        label: "Œuf fermier",
        emoji: `${Emojis.Egg}`,
        basePrice: 2,
        description: "Parfait pour faire gonfler tes cookies.",
        kind: "inventory_item",
        metadata: { itemName: "egg" },
        limitPerUser: 10,
        stockPerDay: null,
        weight: RarityWeights.Common
    },
    {
        code: "butter",
        label: "Beurre doux",
        emoji: `${Emojis.Butter}`,
        basePrice: 3,
        description: "Rend tout beaucoup plus fondant.",
        kind: "inventory_item",
        metadata: { itemName: "butter" },
        limitPerUser: 10,
        stockPerDay: null,
        weight: RarityWeights.Uncommon
    },
    {
        code: "chocolate",
        label: "Chocolat noir",
        emoji: `${Emojis.Chocolate}`,
        basePrice: 5,
        description: "Pour des bûches et des desserts bien gourmands.",
        kind: "inventory_item",
        metadata: { itemName: "chocolate" },
        limitPerUser: 10,
        stockPerDay: null,
        weight: RarityWeights.Uncommon
    },
    {
        code: "duck_liver",
        label: "Foie de canard",
        emoji: `${Emojis.DuckLiver}`,
        basePrice: 8,
        description: "Ingrédient rare pour recettes festives d'exception.",
        kind: "inventory_item",
        metadata: { itemName: "duck_liver" },
        limitPerUser: 5,
        stockPerDay: 20,
        weight: RarityWeights.Rare
    },
    {
        code: "festive_recipe_book",
        label: "Livre de Recettes Festives",
        emoji: `${Emojis.FestiveBook}`,
        basePrice: 20,
        description: "Débloque des recettes premium.",
        kind: "inventory_item",
        metadata: { itemName: "festive_recipe_book" },
        limitPerUser: 1,
        stockPerDay: 5,
        weight: RarityWeights.Rare
    },
    {
        code: "ancient_recipe_book",
        label: "Ancien Livre de Recettes",
        emoji: `${Emojis.AncientBook}`,
        basePrice: 40,
        description: "Débloque des recettes anciennes.",
        kind: "inventory_item",
        metadata: { itemName: "ancient_recipe_book" },
        limitPerUser: 1,
        stockPerDay: 5,
        weight: RarityWeights.Rare,
    },
    {
        code: "magic_spatula",
        label: "Spatule Magique",
        emoji: `${Emojis.MagicSpatula}`,
        basePrice: 40,
        description: "Permet de récupérer automatiquement les recettes terminées (permanent).",
        kind: "inventory_item",
        metadata: { itemName: "magic_spatula" },
        limitPerUser: 1,
        stockPerDay: 5,
        weight: RarityWeights.Rare
    },
    {
        code: "garden_gnome",
        label: "Nain de jardin",
        emoji: `${Emojis.GardenGnome}`,
        basePrice: 22,
        description: "Raccourcit le temps de cuisson de toutes tes recettes de **10%** (permanent).",
        kind: "inventory_item",
        metadata: { itemName: "garden_gnome" },
        limitPerUser: 1,
        stockPerDay: 5,
        weight: RarityWeights.Rare
    },
    {
        code: "frozen_hourglass",
        label: "Sablier Givré",
        emoji: `${Emojis.FrozenHourglass}`,
        basePrice: 60,
        description: "Raccourcit le temps de cuisson de toutes tes recettes de **30%** (permanent).",
        kind: "inventory_item",
        metadata: { itemName: "frozen_hourglass" },
        limitPerUser: 1,
        stockPerDay: 2,
        weight: RarityWeights.Epic
    },
    {
        code: "mitt",
        label: "Gant de cuisine enchanté",
        emoji: `${Emojis.Mitt}`,
        basePrice: 45,
        description: "Permet d'avoir **15%** de chance de doubler la production d'une recette (permanent).",
        kind: "inventory_item",
        metadata: { itemName: "mitt" },
        limitPerUser: 1,
        stockPerDay: 3,
        weight: RarityWeights.Epic
    },
    {
        code: "malevolent_mitt",
        label: "Gant de cuisine maléfique",
        emoji: `${Emojis.MalevolentMitt}`,
        basePrice: 30,
        description: "Permet de doubler les chances d'un chapardage (36h).",
        kind: "inventory_item",
        metadata: { itemName: "malevolent_mitt" },
        limitPerUser: 1,
        stockPerDay: 3,
        weight: RarityWeights.Epic
    }
];

function weightedPickN<T extends { weight: number }>(
    arr: T[],
    n: number,
    rand: () => number
): T[] {
    const pool = [...arr];
    const picked: T[] = [];

    for (let k = 0; k < n && pool.length > 0; k++) {
        const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0);
        let r = rand() * totalWeight;
        let chosenIndex = 0;

        for (let i = 0; i < pool.length; i++) {
            r -= pool[i].weight;
            if (r <= 0) {
                chosenIndex = i;
                break;
            }
        }

        picked.push(pool[chosenIndex]);
        pool.splice(chosenIndex, 1);
    }

    return picked;
}

async function createDailyShopFor(day: Date): Promise<DailyShop & { items: DailyShopItem[] }> {

    const seed = crypto.randomBytes(8).toString('hex');
    const rand = (() => {
        let h = crypto.createHash('sha256').update(seed).digest();
        let idx = 0;
        return () => {
            if (idx >= h.length) {
                h = crypto.createHash('sha256').update(h).digest();
                idx = 0;
            }
            return h[idx++] / 256;
        };
    })();
    const picked = weightedPickN(SHOP_CATALOG, 5, rand);
    const shop = await prisma.dailyShop.create({
        data: {
            seed: seed,
            day,
            items: {
                create: picked.map((entry, idx) => ({
                    name: entry.code,
                    price: entry.basePrice,
                    stock: entry.stockPerDay,
                    limitPerUser: entry.limitPerUser,
                    metadata: {
                        code: entry.code,
                        kind: entry.kind,
                        itemName: entry.metadata?.itemName ?? null,
                        ovenIndex: entry.metadata?.ovenIndex ?? null,
                        order: idx,
                    },
                })),
            },
        },
        include: { items: true },
    });

    return shop;
}

export async function ensureDailyShop(day: Date = getFranceDayAnchorUTC()): Promise<DailyShop & { items: DailyShopItem[] }> {
    const existing = await prisma.dailyShop.findUnique({
        where: { day },
        include: { items: true },
    });

    if (existing) return existing as DailyShop & { items: DailyShopItem[] };

    return createDailyShopFor(day);
}
function getItemName(item: DailyShopItem): string {
    const it = SHOP_CATALOG.find((e) => e.code === item.name);
    const label = it?.label ?? item.name;
    return label;
}
export function buildShopPanel(shop: DailyShop & { items: DailyShopItem[] }) {
    const builder = new BiscottiBuilder()
        .addTextDisplayComponents((td) =>
            td.setContent(
                `### ${Emojis.Gift} Boutique du jour\nBienvenue au marché de Noël ! Chaque jour, de nouveaux objets apparaissent dans les étals...`,
            ),
        )
        .addSeparatorComponents((sp) =>
            sp.setDivider(true).setSpacing(SeparatorSpacingSize.Large),
        );

    const items = [...shop.items].sort((a, b) => {
        const ma = getShopItemMetadata(a).order ?? 0;
        const mb = getShopItemMetadata(b).order ?? 0;
        return ma - mb;
    });

    for (const it of items) {
        builder.addSectionComponents((sc) => {
            sc.addTextDisplayComponents((td) => {
                const code = getShopItemMetadata(it).code;
                const def = SHOP_CATALOG.find((e) => e.code === code);

                const label = getItemName(it);
                const emoji = def?.emoji ?? "🎁";
                const desc = def?.description ?? "Un objet mystérieux du marché de Noël.";
                const price = it.price;
                const stockText =
                    it.stock === null ? "_Stock illimité_" : `Stock: \`${it.stock}\``;
                const limitText =
                    it.limitPerUser != null
                        ? `Limite par personne: \`${it.limitPerUser}\``
                        : "_Aucune limite par personne_";

                return td.setContent(
                    `### ${emoji} ${label} - \`${price}\`${Emojis.Sugar}\n${desc}\n${stockText} | ${limitText}`,
                );
            })
            if (it.stock === null || it.stock > 0) {
                sc.setButtonAccessory((btn) =>
                    new ButtonBuilder()
                        .setCustomId(`shop:buy:${it.id}`)
                        .setLabel("Acheter")
                        .setStyle(ButtonStyle.Primary),
                );
            } else {
                sc.setButtonAccessory((btn) =>
                    new ButtonBuilder()
                        .setCustomId(`shop:buy:${it.id}`)
                        .setLabel("Épuisé")
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(true),
                );
            }
            return sc;
        });
        builder.addSeparatorComponents((sp) => {
            sp.setDivider(true).setSpacing(SeparatorSpacingSize.Small);
            return sp;
        });
    }
    const nextRefresh = getNextMidnightInFrance();
    builder.addTextDisplayComponents((td) =>
        td.setContent(
            `Retrouvez des nouveaux stock dans ${formatDiscordRelativeTime(nextRefresh)}.`,
        ),
    );

    return builder;
}

export async function ensureShopMessage(client: Client, channelId: string) {
    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased() || !(channel instanceof TextChannel)) {
        return;
    }
    const shop = await ensureDailyShop();
    const panel = buildShopPanel(shop);

    const existing = await channel.messages.fetch(SHOP_MESSAGE_ID);

    if (existing) {
        await existing.edit({
            components: [panel],
            flags: MessageFlags.IsComponentsV2,
        });
    } else {
        await channel.send({
            components: [panel],
            flags: MessageFlags.IsComponentsV2,
        });
    }
}
async function finalizePurchase(userId: string, item: DailyShopItem) {
    const expiredAt = item.name === "malevolent_mitt" ? new Date(Date.now() + 36 * 60 * 60 * 1000) : null;

    try {
        await prisma.$transaction(async (tx) => {
            const day = getFranceDayAnchorUTC();
            await tx.dailyShop.update({
                where: { day },
                data: {
                    items: {
                        update: {
                            where: { id: item.id },
                            data: {
                                stock: item.stock !== null ? { decrement: 1 } : null,
                            },
                        }
                    }
                }
            });
            await tx.item.upsert({
                where: { userId_name: { userId, name: item.name } },
                update: { quantity: { increment: 1 }, expiresAt: expiredAt },
                create: { userId, name: item.name, quantity: 1, expiresAt: expiredAt },
            });
            await tx.purchase.create({
                data: {
                    userId,
                    itemName: item.name,
                    pricePaid: item.price,
                    qty: 1,
                    dailyItemId: item.id,
                },
            });
            updateHouseSugar(userId, -item.price);
        });
        addMalevolentMittToCache(userId, item.name, expiredAt);
    } catch (e) {
        throw e;
    }
}
export async function buyShopItem(interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith('shop:buy:')) return;
    const itemId = interaction.customId.split(':')[2];
    const userId = interaction.user.id;
    const user = await isUserInDb(userId);

    if (!user) {
        return interaction.reply({
            content: `*Des lutins te barrent le passage*\n\nTu pourrais commencer par créer ta \`maison\` avec la commande \`/maison\` non..? On va être en retard pour Noël ! 🍬`,
            flags: MessageFlags.Ephemeral
        });
    }
    const item = await prisma.dailyShopItem.findUnique({
        where: { id: itemId }
    })
    if (!item) {
        return interaction.reply({
            content: `Le Père Noël a déjà vendu cet article...`,
            flags: MessageFlags.Ephemeral
        });
    }

    if (item.limitPerUser != null) {
        const owned = await prisma.item.findUnique({
            where: {
                userId_name: {
                    userId,
                    name: item.name,
                },
            },
            select: { quantity: true },
        });

        const alreadyHas = owned?.quantity ?? 0;
        if (alreadyHas >= item.limitPerUser) {
            return interaction.reply({
                content: `Les lutins sont formels : tu as déjà atteint la quantité maximale pour cet objet.\nTu ne peux pas en acheter plus que \`${item.limitPerUser}\` pour toi-même ${Emojis.Gift}`,
                flags: MessageFlags.Ephemeral,
            });
        }
    }
    await addSugarDaily(userId);
    const success = await tryDebitSugar(userId, item.price);
    if (!success) {
        return interaction.reply({
            content: `Bon... ben ça sera pas pour aujourd'hui cette recette, il faudrait que tu aies un peu plus de sucres d'orge pour acheter cet item ! ${Emojis.Sugar}`,
            flags: MessageFlags.Ephemeral
        });
    }
    try {
        await finalizePurchase(userId, item);
    } catch (e) {
        return interaction.reply({
            content: `Oh.. une erreur est survenue, le Père Noël a peut-être eu un contretemps...\n-# Aucun débit ni transaction n'ont été effectués. Réessaie plus tard.`,
            flags: MessageFlags.Ephemeral
        });
    }

    await interaction.reply({
        content: `Tu as acheté ${getItemName(item)} pour ${item.price} sucres d'orge ! ${Emojis.Sugar}`,
        flags: MessageFlags.Ephemeral
    });
    addItemToCache(userId, item.name, 1);
    const shop = await ensureDailyShop();
    const panel = buildShopPanel(shop);
    await interaction.message.edit({
        components: [panel],
        flags: MessageFlags.IsComponentsV2,
    });
}

export async function shopInterval(client: Client, channelId: string) {
    await retryDbWithTimeout(async () => await ensureShopMessage(client, channelId));
    setInterval(async () => {
        const now = new Date();
        if (isMidnightInFrance(now)) {
            await retryDbWithTimeout(async () => await ensureShopMessage(client, channelId));;
        }
    }, 60 * 1000);
}
