import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { CommandBuilder } from "../../../config/CommandBuilder.js";
import { prisma } from "../../../config/Prisma.js";
import { Emojis, isUserInDb } from "../../../utils/main.js";
import { Item } from "@prisma/client";
const CACHE_TTL_MS = 5 * 60 * 1000;
type UserInfoCacheEntry = {
    inDb: boolean;
    expiresAt: number;
    items: Item[];
};
const userInfoCache: Map<string, UserInfoCacheEntry> = new Map();
async function getCachedUserInfo(userId: string): Promise<UserInfoCacheEntry | null> {
    const entry = userInfoCache.get(userId);
    if (entry && entry.expiresAt > Date.now()) {
        return entry;
    }
    const inDb = await isUserInDb(userId);
    const shields = inDb
        ? await prisma.item.findMany({
            where: { userId, name: "frozen_shield", expiresAt: null },
        })
        : [];
    const newEntry: UserInfoCacheEntry = {
        inDb,
        expiresAt: Date.now() + CACHE_TTL_MS,
        items: shields
    };
    userInfoCache.set(userId, newEntry);
    return newEntry;
}
export default CommandBuilder(
    {
        name: "bouclier",
        description: "Permet d'activer ton bouclier givré",
        permissions: [PermissionFlagsBits.SendMessages],
        cooldown: 10,
    },
    async (interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const userId = interaction.user.id;
        const userCtx = await getCachedUserInfo(userId);
        if (!userCtx || !userCtx.inDb) {
            return interaction.editReply({
                content: `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore de profil... Et si tu en créais un avec la commande \`/maison\` ? ${Emojis.Snowflake}`,
            });
        }
        if (userCtx.items.length === 0) {
            return interaction.editReply({
                content: `Tu n'as pas de bouclier givré à activer dans ton inventaire.`,
            });
        }
        const now = new Date();
        await prisma.item.updateMany({
            where: { userId, name: "frozen_shield", expiresAt: null },
            data: { expiresAt: new Date(now.getTime() + 12 * 60 * 60 * 1000) },
        });
        return interaction.editReply({
            content: `${Emojis.Snowflake} Tu as activé ton bouclier givré ! Il te protégera des chapardages pendant les prochaines 12 heures. ${Emojis.Snowflake}`,
        });
    }
)