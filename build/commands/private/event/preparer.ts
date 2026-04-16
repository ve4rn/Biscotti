import { CommandBuilder } from "../../../config/CommandBuilder.js";
import { PermissionFlagsBits, MessageFlags } from "discord.js";
import { isUserInDb, Emojis, addSugarDaily, clearEmptyInventory } from "../../../utils/main.js";
import { updateCachedUserOvens, autoClaimIfMagicSpatula } from "./fourneaux.js";
import { prisma } from "../../../config/Prisma.js";
import { updateHouseOven } from "./maison.js";
import { formatDiscordRelativeTime } from "../../../utils/time.js";
import {
    PREPARATION_ITEM_NAMES,
    DESSERT_RECIPES,
    buildInventoryMap,
    canMakeRecipe,
    getMissingForRecipe,
    hasFrozenHourglass,
    hasGardenGnome,
} from "../../../data/cuisine.js";

const CACHE_TTL_MS = 3 * 60 * 1000;
type Item = {
    id: string;
    userId: string;
    name: string;
    quantity: number;
    expiresAt: Date | null;
    createdAt: Date;
}
type UserInfoCacheEntry = {
    inDb: boolean;
    expiresAt: number;
    items: Item[];
};

const userInfoCache: Map<string, UserInfoCacheEntry> = new Map();
function getLiveCacheEntry(userId: string): UserInfoCacheEntry | null {
    const entry = userInfoCache.get(userId);
    if (!entry) return null;

    if (entry.expiresAt <= Date.now()) {
        userInfoCache.delete(userId);
        return null;
    }

    return entry;
}
export function addItemToCache(userId: string, itemName: string, quantity: number) {
    const ctx = getLiveCacheEntry(userId);
    if (!ctx) return;
    const existingItem = ctx.items.find(i => i.name === itemName);
    if (existingItem) {
        existingItem.quantity += quantity;
    } else {
        ctx.items.push({
            id: `cache-${itemName}-${Date.now()}`,
            userId,
            name: itemName,
            quantity,
            expiresAt: null,
            createdAt: new Date(),
        });
    }
}
async function getCachedUserInfo(userId: string): Promise<UserInfoCacheEntry | null> {
    const entry = userInfoCache.get(userId);
    if (entry && entry.expiresAt > Date.now()) {
        return entry;
    }

    const inDb = await isUserInDb(userId);
    const items = await prisma.item.findMany({
        where: { userId, name: { in: [...PREPARATION_ITEM_NAMES] } }
    });
    if (inDb) await addSugarDaily(userId);
    const newEntry: UserInfoCacheEntry = {
        inDb,
        expiresAt: Date.now() + CACHE_TTL_MS,
        items
    };
    userInfoCache.set(userId, newEntry);
    return newEntry;
}
function normalize(str: string): string {
    return (str || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .trim();
}
export default CommandBuilder(
    {
        name: 'preparer',
        description: 'Préparer une recette',
        permissions: [PermissionFlagsBits.SendMessages],
        cooldown: 10,
        args: [
            {
                name: 'recette',
                description: 'La recette',
                type: 'String',
                required: true,
                autocomplete: true,
            }
        ]
    },
    async (interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const user = interaction.user;
        const userId = user.id;
        await autoClaimIfMagicSpatula(userId);
        const userCtx = await getCachedUserInfo(userId);
        if (!userCtx || !userCtx.inDb) {
            return interaction.editReply({
                content: `Oh tu es là toi ? Avant de préparer un dessert, il faut que tu crées ta maison avec la commande \`/maison\` ! 🍬`,
            })
        }
        const dessertName = interaction.options.getString('recette', true);
        if (dessertName === 'create_house') {
            return interaction.editReply({
                content: `Avant de préparer des desserts, il faut que tu crées ta maison avec la commande \`/maison\` ! 🍬`,
            });
        }
        const ovens = await prisma.ovenSlot.findMany({
            where: { userId, unlocked: true, state: 'IDLE' },
        });
        if (ovens.length === 0) {
            return interaction.editReply({
                content: `Oups... tous tes petits fours chantent déjà en cœur ${Emojis.Snowflake}\nJe n'ai plus de place pour une nouvelle recette... Mais dès que la place se libère, je suis prêt à t'aider ! ${Emojis.Cookie}`,
            })
        }
        const firstOven = ovens[0];
        const inv = buildInventoryMap(userCtx.items);
        const recipe = DESSERT_RECIPES.find(r => r.id === dessertName);
        if (!recipe) {
            return interaction.editReply({
                content: `Hmm... Je ne connais pas cette recette ${Emojis.Cookie}\nMes lutins me disent que tu essayes de me jouer un tour !`,
            });
        }
        if (!canMakeRecipe(recipe, inv)) {
            return interaction.editReply({
                content: [
                    `Oh non... il manque quelques ingrédients dans ta petite cuisine ${Emojis.Cookie}`,
                    "Les lutins me disent qu'on ne peut pas préparer cette recette pour l'instant... Mais un petit tour au marché et hop, on pourra cuisiner ensemble !"
                ].join('\n'),
            });
        }
        const reducedTime = hasFrozenHourglass(inv) ? 0.7 : hasGardenGnome(inv) ? 0.90 : 1.0;
        const duration = Math.floor(recipe.durationMs * reducedTime);
        const startedAt = new Date();
        const finishesAt = new Date(Date.now() + duration);
        await prisma.$transaction(async (tx) => {
            for (const [ingName, needed] of Object.entries(recipe.ingredients)) {
                await tx.item.updateMany({
                    where: { userId, name: ingName },
                    data: { quantity: { decrement: needed ?? 0 } }
                });
            }
            const ctx = userInfoCache.get(userId);
            if (ctx) {
                const inv = buildInventoryMap(ctx.items);

                for (const [ingName, needed] of Object.entries(recipe.ingredients)) {
                    const n = needed ?? 0;
                    if (!n) continue;
                    inv[ingName] = Math.max(0, (inv[ingName] || 0) - n);
                    if (inv[ingName] === 0) {
                        delete inv[ingName];
                    }
                }

                const baseItemTemplate = ctx.items[0];
                ctx.items = Object.entries(inv).map(([name, qty], i) => ({
                    id: `cache-${name}-${i}`,
                    userId,
                    name,
                    quantity: qty,
                    expiresAt: baseItemTemplate?.expiresAt ?? null,
                    createdAt: baseItemTemplate?.createdAt ?? new Date(),
                }));

                ctx.expiresAt = Date.now() + CACHE_TTL_MS;
                userInfoCache.set(userId, ctx);
            }

            await tx.ovenSlot.update({
                where: { id: firstOven.id },
                data: {
                    state: 'COOKING',
                    startedAt,
                    recipeName: recipe.id,
                    finishesAt,
                }
            });
        });
        updateCachedUserOvens(userId, firstOven.index, {
            state: "COOKING",
            startedAt,
            recipeName: recipe.id,
            finishesAt,
        });
        updateHouseOven(userId, firstOven.index, {
            state: "COOKING",
            startedAt,
            recipeName: recipe.id,
            finishesAt,
        });
        await clearEmptyInventory(userId);
        return interaction.editReply({
            content: `Miam miam ! Les lutins se mettent immédiatement au travail pour préparer un(e) **${recipe.name}** ${Emojis.Cookie}\nÇa va prendre un peu de temps, ils prévoient que ce sera prêt ${formatDiscordRelativeTime(Date.now() + duration)}${reducedTime < 1.0 ? hasFrozenHourglass(inv) ? ` (${Emojis.FrozenHourglass})` : ` (${Emojis.GardenGnome})` : ""}. En attendant, tu peux préparer d'autres choses ou vaquer à tes occupations !`,
        });
    },
    async (interaction, app) => {
        const focused = interaction.options.getFocused(true);

        const query = String(focused?.value ?? '');
        const userId = interaction.user.id;
        const userCtx = await getCachedUserInfo(userId);
        if (!userCtx || !userCtx.inDb) {
            return interaction.respond([
                { name: "Et si tu faisais /maison d'abord ?", value: "create_house" }
            ]);
        }
        const inv = buildInventoryMap(userCtx.items);

        const normalizedQuery = normalize(query);

        const entries = DESSERT_RECIPES
            .map(r => {
                const doable = canMakeRecipe(r, inv);
                const missing = doable ? [] : getMissingForRecipe(r, inv);
                return { recipe: r, doable, missing };
            })
            .filter(e => {
                if (!normalizedQuery) return true;
                return normalize(e.recipe.name).includes(normalizedQuery);
            })
            .sort((a, b) => Number(b.doable) - Number(a.doable))
            .slice(0, 25);

        return interaction.respond(
            entries.map(e => {
                const { recipe, doable, missing } = e;
                const baseName = recipe.name;
                const suffix = doable
                    ? ""
                    : ` | manque: ${missing.join(", ")}`;

                return {
                    name: doable
                        ? `✅ ${baseName}`
                        : `❌ ${baseName}${suffix}`,
                    value: recipe.id,
                };
            })
        );

    }
)
