import {
    ChatInputCommandInteraction,
    ContainerBuilder,
    MessageFlags,
    SeparatorSpacingSize,
    StringSelectMenuBuilder,
    StringSelectMenuInteraction,
} from "discord.js";
import { PermissionFlagsBits } from "discord.js";
import { CommandBuilder } from "../../../config/CommandBuilder.js";
import { prisma } from "../../../config/Prisma.js";
import { PnContribution, UserXp } from "@prisma/client";
import { getFranceDayAnchorUTC } from "../../../utils/avent.js";
type LeaderboardType = "xp" | "pn";

type LeaderboardEntryXp = {
    type: LeaderboardType;
    entries: UserXp[];
};

type LeaderboardEntryPn = {
    type: LeaderboardType;
    entries: PnContribution[];
};

type LeaderboardEntry = LeaderboardEntryXp | LeaderboardEntryPn;

const LEADERBOARD_CACHE_TTL = 10 * 60_000;
const leaderboardCache = new Map<
    string,
    { xp: UserXp[]; pn: PnContribution[]; t: number }
>();
const CACHE_KEY = "global";

function fmtLeaderboard(entry: LeaderboardEntry, interaction: ChatInputCommandInteraction | StringSelectMenuInteraction): string {
    const lines: string[] = [];

    if (entry.type === "xp") {
        const xpEntries = (entry as LeaderboardEntryXp).entries;
        if (xpEntries.length === 0) {
            return `_Aucune donnée XP disponible pour le moment._`;
        }

        xpEntries.slice(0, 10).forEach((e, idx) => {
            const rank = idx + 1;
            const medal =
                rank === 1
                    ? "🥇"
                    : rank === 2
                    ? "🥈"
                    : rank === 3
                    ? "🥉"
                    : "▫️";
            lines.push(
                `${medal} \`${rank.toString().padStart(2, " ")}\` ${getDisplayName(e.userId, interaction)} - Niveau **${e.level}** (${e.xp} XP)`
            );
        });
    } else {
        const pnEntries = (entry as LeaderboardEntryPn).entries;
        if (pnEntries.length === 0) {
            return `_Aucune contribution PN enregistrée pour aujourd'hui._`;
        }

        pnEntries.slice(0, 10).forEach((e, idx) => {
            const rank = idx + 1;
            const medal =
                rank === 1
                    ? "🥇"
                    : rank === 2
                    ? "🥈"
                    : rank === 3
                    ? "🥉"
                    : "▫️";
            lines.push(
                `${medal} \`${rank.toString().padStart(2, " ")}\` ${getDisplayName(e.userId, interaction)} - **${e.amountPN} PN**`
            );
        });
    }

    return lines.join("\n");
}

async function getLeaderboardFromCache() {
    const now = Date.now();
    const cached = leaderboardCache.get(CACHE_KEY);

    if (cached && now - cached.t < LEADERBOARD_CACHE_TTL) {
        return cached;
    }

    const today = getFranceDayAnchorUTC(new Date());

    const [xp, pn] = await Promise.all([
        prisma.userXp.findMany({
            orderBy: [{ level: "desc" }, { xp: "desc" }],
            take: 10,
        }),
        prisma.pnContribution.findMany({
            where: { day: today },
            orderBy: { amountPN: "desc" },
            take: 10,
        }),
    ]);

    const data = { xp, pn, t: now };
    leaderboardCache.set(CACHE_KEY, data);
    return data;
}
function getDisplayName(userId: string, interaction: ChatInputCommandInteraction | StringSelectMenuInteraction): string {
    return interaction.guild?.members.cache.get(userId)?.displayName || "Utilisateur inconnu";
}
function renderLeaderboardPanel(
    type: LeaderboardType,
    xpEntries: UserXp[],
    pnEntries: PnContribution[],
    interaction: ChatInputCommandInteraction | StringSelectMenuInteraction
): ContainerBuilder {
    const container = new ContainerBuilder();
    container.setAccentColor(0x5691ff);

    const title =
        type === "xp" ? "Classement XP (global)" : "Classement Points de Noël (PN)";

    container
        .addTextDisplayComponents((td) =>
            td.setContent(`### ${title}`)
        )
        .addSeparatorComponents((sb) =>
            sb.setSpacing(SeparatorSpacingSize.Large).setDivider(true)
        );

    const entry: LeaderboardEntry =
        type === "xp"
            ? { type: "xp", entries: xpEntries }
            : { type: "pn", entries: pnEntries };

    const body = fmtLeaderboard(entry, interaction);

    container.addTextDisplayComponents((td) => td.setContent(body));
    container.addSeparatorComponents((sb) =>
        sb.setSpacing(SeparatorSpacingSize.Large).setDivider(true)
    );

    container.addActionRowComponents((ar) =>
        ar.addComponents(
            new StringSelectMenuBuilder()
                .setCustomId("leaderboard_type_select")
                .setPlaceholder("Sélectionner un classement")
                .setMinValues(1)
                .setMaxValues(1)
                .addOptions(
                    {
                        label: "Classement XP",
                        value: "xp",
                        description: "Voir le classement des niveaux.",
                        default: type === "xp",
                    },
                    {
                        label: "Classement PN",
                        value: "pn",
                        description:
                            "Voir le classement des Points de Noël (contributions du jour).",
                        default: type === "pn",
                    }
                )
        )
    );

    return container;
}

export async function onLeaderboardSelectMenu(
    interaction: StringSelectMenuInteraction
) {
    if (interaction.customId !== "leaderboard_type_select") return;

    const selected = interaction.values[0];
    const type: LeaderboardType = selected === "pn" ? "pn" : "xp";

    const { xp, pn } = await getLeaderboardFromCache();

    const panel = renderLeaderboardPanel(type, xp, pn, interaction);

    await interaction.update({
        components: [panel],
        flags: MessageFlags.IsComponentsV2,
    });
}

export default CommandBuilder(
    {
        name: "classement",
        description: "Affiche le classement XP/PN",
        permissions: [PermissionFlagsBits.SendMessages],
        cooldown: 25,
    },
    async (interaction) => {
        await interaction.deferReply();

        const { xp, pn } = await getLeaderboardFromCache();

        const panel = renderLeaderboardPanel("xp", xp, pn, interaction);

        await interaction.editReply({
            components: [panel],
            flags: MessageFlags.IsComponentsV2,
        });
    }
);
