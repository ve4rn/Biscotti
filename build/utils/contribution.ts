import { Client, TextChannel, ContainerBuilder, SeparatorSpacingSize, MessageFlags, WebhookClient } from "discord.js";
import { prisma } from "../config/Prisma.js";
import { retryDbWithTimeout } from "./main.js";
import { getFranceDayAnchorUTC, getFranceLocalDate, isMidnightInFrance } from "./time.js";

const CONTRIBUTION_MESSAGE_ID = "1444828217063247934";

export function generateMilestones(
    baseJ1 = 60,
    lastDayTarget = 600,
    days = 24
): number[] {
    const paliers: number[] = [];
    if (days <= 1) return [Math.round(baseJ1 / 10) * 10];

    const increment = (lastDayTarget - baseJ1) / (days - 1);

    for (let day = 1; day <= days; day++) {
        const value = baseJ1 + increment * (day - 1);
        const rounded = Math.round(value / 10) * 10;
        paliers.push(rounded);
    }

    return paliers;
}

export function getFranceFirstDecemberAnchorUTC(date = new Date()): Date {
    const fr = getFranceLocalDate(date);
    const year = fr.getFullYear();
    return new Date(Date.UTC(year, 11, 1));
}


function distanceInDaysUTC(date1: Date, date2: Date): number {
    const msInDay = 24 * 60 * 60 * 1000;
    const utc1 = Date.UTC(date1.getUTCFullYear(), date1.getUTCMonth(), date1.getUTCDate());
    const utc2 = Date.UTC(date2.getUTCFullYear(), date2.getUTCMonth(), date2.getUTCDate());
    return Math.floor((utc2 - utc1) / msInDay);
}
function createProgressPanel(
    dayNumber: number,
    currentPN: number,
    targetPN: number
): ContainerBuilder {
    const progressPct = targetPN > 0 ? Math.min(100, Math.round((currentPN / targetPN) * 100)) : 0;
    return new ContainerBuilder()
        .setAccentColor(0xaa1c01)
        .addSectionComponents(sc =>
            sc.setThumbnailAccessory(tb => tb.setURL("https://media.discordapp.net/attachments/1436515410379018414/1440839805742219285/santa.png?ex=691f9e23&is=691e4ca3&hm=c87d549395fa37fb43d843e35b1da8c27d4f959e2bd98dbafa4d0df2fd3dc7f0&=&format=png&quality=lossless&width=960&height=960"))
                .addTextDisplayComponents(td =>
                    td.setContent(`### Contributions au Père Noël - Jour ${dayNumber}`)
                )
        )
        .addSeparatorComponents(sep => sep.setSpacing(SeparatorSpacingSize.Small).setDivider(true))
        .addTextDisplayComponents(td =>
            td.setContent(`Objectif du jour : \`${currentPN}/${targetPN}\` **PN** (\`${progressPct}%\`)`)
        )
}
export async function ensureContributionMessage(client: Client, channelId: string) {
    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased() || !(channel instanceof TextChannel)) {
        return;
    }

    const milestones = generateMilestones();
    const now = new Date();

    const firstDecemberFR = getFranceFirstDecemberAnchorUTC(now);
    const todayFR = getFranceDayAnchorUTC(now);

    const dayIndex = distanceInDaysUTC(firstDecemberFR, todayFR);
    if (dayIndex < 0 || dayIndex >= milestones.length) {
        return;
    }

    const currentMilestone = milestones[dayIndex];
    const existing = await channel.messages.fetch(CONTRIBUTION_MESSAGE_ID);

    const agg = await prisma.pnContribution.aggregate({
        _sum: { amountPN: true },
        where: { day: todayFR },
    });

    const currentPN = agg._sum.amountPN ?? 0;

    const pointsNoel = await prisma.pointsNoel.upsert({
        where: { day: todayFR },
        update: {
            targetPN: currentMilestone,
            currentPN: currentPN,
        },
        create: {
            day: todayFR,
            targetPN: currentMilestone,
            currentPN: currentPN,
        },
    });

    const dayNumber = dayIndex + 1;

    if (existing) {
        await existing.edit({
            components: [createProgressPanel(dayNumber, pointsNoel.currentPN, pointsNoel.targetPN)],
            flags: MessageFlags.IsComponentsV2
        });
    } else {
        await channel.send({
            components: [createProgressPanel(dayNumber, pointsNoel.currentPN, pointsNoel.targetPN)],
            flags: MessageFlags.IsComponentsV2
        });
    }
}

export async function contributionInterval(client: Client, channelId: string) {
    await retryDbWithTimeout(async () => await ensureContributionMessage(client, channelId));
    setInterval(async () => {
        const now = new Date();
        if (isMidnightInFrance(now)) {
            await retryDbWithTimeout(async () => await ensureContributionMessage(client, channelId));
        }
    }, 60 * 1000);
}


