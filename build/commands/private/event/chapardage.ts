import { ContainerBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { CommandBuilder } from '../../../config/CommandBuilder.js';
import crypto from 'crypto';
import { prisma } from '../../../config/Prisma.js';
import { Item } from '@prisma/client';
import { areAllUsersInDb, Emojis } from '../../../utils/main.js';
import { updateHouseSugar } from './maison.js';
type Range = { start: number; end: number; label: string; value: string };

const MIN = 1;
const MAX = 100;

const mkRange = (start: number, size: number): Range | null => {
    const end = start + size - 1;
    if (start < MIN || end > MAX) return null;
    return { start, end, label: `${start}-${end}`, value: `${start}-${end}` };
};


const allRanges = (size: number): Range[] => {
    const res: Range[] = [];
    const maxStart = MAX - size + 1;
    for (let s = MIN; s <= maxStart; s++) {
        const r = mkRange(s, size);
        if (r) res.push(r);
    }
    return res;
};

const parseInputPrefixes = (q: string): { startPrefix?: string; endPrefix?: string } => {
    const s = q.trim();
    if (!s) return {};
    const m = s.match(/^(\d{1,3})(?:\s*-\s*(\d{0,3}))?$/);
    if (!m) return {};
    const startPrefix = m[1];
    const endPrefix = m[2] ?? undefined;
    return { startPrefix, endPrefix };
};

const filterByPrefixes = (ranges: Range[], startPrefix?: string, endPrefix?: string): Range[] => {
    return ranges.filter(r => {
        const sOk = startPrefix ? String(r.start).startsWith(startPrefix) : true;
        const eOk = endPrefix ? String(r.end).startsWith(endPrefix) : true;
        return sOk && eOk;
    });
};

const parseExactRange = (input: string, size: number): Range | null => {
    const m = input.trim().match(/^(\d{1,3})\s*-\s*(\d{1,3})$/);
    if (!m) return null;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (!Number.isInteger(a) || !Number.isInteger(b)) return null;
    if (a < MIN || b > MAX) return null;
    if (b - a + 1 !== size) return null;
    return mkRange(a, size);
};

const roll100 = () => {
    let byte = 0;
    do {
        byte = crypto.randomBytes(1)[0];
    } while (byte >= 200);
    return (byte % 100) + 1;
};


export function computeSugarSteal(
    userSugar: number,
    targetSugar: number,
): number {

    if (targetSugar <= 0) {
        return 0;
    }

    const diff = targetSugar - userSugar;


    let maxPercent: number;

    if (diff <= 0) {
        maxPercent = 0.05;
    } else if (diff <= targetSugar / 2) {
        maxPercent = 0.10;
    } else {
        maxPercent = 0.15;
    }

    const minPercent = maxPercent / 2;
    const random01 = crypto.randomBytes(1)[0] / 256;
    const percent = minPercent + random01 * (maxPercent - minPercent);

    let amount = Math.floor(targetSugar * percent);

    if (amount < 1) amount = 1;
    if (amount > targetSugar) amount = targetSugar;

    return amount
}

function makeResultContainer(params: {
    targetTag: string;
    range: Range;
    roll: number;
    success: boolean;
    potential: number;
}): ContainerBuilder {
    const { targetTag, range, roll, success, potential } = params;
    let color = success ? 0x22c55e : 0xef4444;
    const container = new ContainerBuilder()
        .setAccentColor(color)
        .addTextDisplayComponents(td =>
            td.setContent(`### Chapardage de sucreries ${Emojis.Sugar}`)
        )
        .addSeparatorComponents(sep => sep.setSpacing(1).setDivider(false))
        .addTextDisplayComponents(td =>
            td.setContent(
                [`Tu as tenté de dérober des sucreries à **${targetTag}** dans la plage \`${range.label}\`.`,
                `${success ? `Bravo ! Tu as réussi à voler ${potential} sucreries.` : `Manque de pot ! Ton dé est tombé sur **${roll}**, tu es passé à côté de ${potential} sucreries...`}`].join("\n")
            )
        )
    return container;
}
type UserInfoCache = {
    id: string;
    sugar: number;
    items: Partial<Item>[];
    expiredAt: number;
    nextSealAt: Date;
}
const userInfoCache = new Map<string, UserInfoCache>();
async function getPlayerCtx(userId: string): Promise<UserInfoCache> {
    const userInfo = userInfoCache.get(userId);
    if (userInfo && userInfo.expiredAt > Date.now()) {
        return userInfo;
    }
    const [sugarRow, items, userRow] = await Promise.all([
        prisma.sugar.findUnique({ where: { userId } }),
        prisma.item.findMany({
            where: { userId, name: { in: ["malevolent_mitt", "frozen_shield"] } },
            select: { name: true, expiresAt: true },
        }),
        prisma.user.findUnique({
            where: { id: userId },
            select: { lastStealAt: true },
        }),
    ]);

    const nextSealAt = userRow?.lastStealAt ? new Date(userRow.lastStealAt.getTime() + 24 * 60 * 60 * 1000) : new Date(0);
    const newUserInfo: UserInfoCache = {
        id: userId,
        sugar: sugarRow ? sugarRow.amount : 0,
        items,
        expiredAt: Date.now() + 3 * 60 * 1000,
        nextSealAt,
    };
    userInfoCache.set(userId, newUserInfo);
    return newUserInfo;
}
function getLiveCacheEntry(userId: string): UserInfoCache | null {
    const entry = userInfoCache.get(userId);
    if (!entry) return null;

    if (entry.expiredAt <= Date.now()) {
        userInfoCache.delete(userId);
        return null;
    }

    return entry;
}
export function addMalevolentMittToCache(userId: string, itemName: string, expiresAt: Date | null) {
    if (itemName !== "malevolent_mitt") return;
    const ctx = getLiveCacheEntry(userId);
    if (!ctx) return;

    const existingItem = ctx.items.find(i => i.name === itemName);
    if (existingItem) {
        existingItem.expiresAt = expiresAt;
        return;
    }

    ctx.items.push({
        id: `cache-${itemName}-${Date.now()}`,
        userId,
        name: itemName,
        expiresAt,
        createdAt: new Date(),
    });
}
function getUserRangeSizeFrom(items: Partial<Item>[]): number {
    const hasMalevolentMitt = items.some(item => item.name === "malevolent_mitt") ?? false;
    return hasMalevolentMitt ? 50 : 25;
}
function hasActiveFrozenShield(userInfo: UserInfoCache): boolean {
    const shieldItem = userInfo.items.find(item => item.name === "frozen_shield");
    if (!shieldItem) return false;
    if (!shieldItem.expiresAt) return false;
    return shieldItem.expiresAt > new Date();
}
const rangesCache = new Map<number, Range[]>();
const samplesCache = new Map<number, Range[]>();

function getRanges(size: number): Range[] {
    let r = rangesCache.get(size);
    if (!r) {
        r = allRanges(size);
        rangesCache.set(size, r);
    }
    return r!;
}

function getSamples(size: number): Range[] {
    let s = samplesCache.get(size);
    if (!s) {
        const pool = getRanges(size).slice();
        const n = Math.min(25, pool.length);
        for (let i = 0; i < n; i++) {
            const j = i + Math.floor(Math.random() * (pool.length - i));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        s = pool.slice(0, n);
        samplesCache.set(size, s);
    }
    return s!;
}

export default CommandBuilder(
    {
        name: 'chapardage',
        description: 'Permet de dérober des sucreries à un autre utilisateur.',
        permissions: [PermissionFlagsBits.SendMessages],
        cooldown: 60,
        args: [
            {
                name: 'cible',
                description: 'Utilisateur à cibler pour le chapardage.',
                type: 'User',
                required: true,
            },
            {
                name: 'plage',
                description: 'Plage de numéros à cibler pour le chapardage (ex: 10-34).',
                type: 'String',
                required: true,
                autocomplete: true,
            }
        ]
    },
    async (interaction) => {
        await interaction.deferReply({ flags: 'Ephemeral' });
        const userId = interaction.user.id;

        const targetUser = interaction.options.getUser('cible', true);
        if (targetUser.bot || targetUser.id === "526194118892716073") {
            return interaction.editReply({
                content: `Tu ne peux pas chaparder des sucreries à ce membre ! ${Emojis.MalevolentMitt}`,
            });
        }
        const trancheStr = interaction.options.getString('plage', true).trim();

        const registered = await areAllUsersInDb([userId, targetUser.id]);
        if (!registered) {
            return interaction.editReply({
                content: `*Des petits lutins te barrent la route...*\nOn dirait que toi ou ta cible n'avez pas encore de profil... Et si vous en créiez un avec la commande \`/maison\` ? ${Emojis.Snowflake}`,
            });
        }
        if (targetUser.id === userId) {
            return interaction.editReply({
                content: `Tu ne peux pas chaparder tes propres sucreries ! ${Emojis.MalevolentMitt}`,
            });
        }
        const thiefCtx = await getPlayerCtx(userId);
        const nextSealAt = thiefCtx.nextSealAt;
        if (nextSealAt > new Date()) {
            return interaction.editReply({
                content: `Tu as déjà chapardé des sucreries dans les dernières 24 heures ! Tu pourras retenter ta chance <t:${Math.floor(nextSealAt.getTime() / 1000)}:R> ${Emojis.Snowflake}`,
            });
        }
        const targetCtx = await getPlayerCtx(targetUser.id);
        if (hasActiveFrozenShield(targetCtx) || targetCtx.sugar <= 0) {
            return interaction.editReply({
                content: "Tu ne peux pas chaparder des sucreries à cette cible !",
            })
        }
        const userRangeSize = getUserRangeSizeFrom(thiefCtx.items);
        const exact = parseExactRange(trancheStr, userRangeSize);
        if (!exact) {
            const [sample] = getSamples(userRangeSize);
            return interaction.editReply({
                content: `Oh oh, cette plage n'est pas valide. Donne une plage **exacte de ${userRangeSize}** (ex: \`${sample.label}\`).`,
            });
        }

        const potential = computeSugarSteal(thiefCtx.sugar, targetCtx.sugar);
        const roll = roll100();

        const success = exact.start <= roll && roll <= exact.end;

        const container = makeResultContainer({
            targetTag: targetUser.tag,
            range: exact,
            roll,
            success,
            potential,
        })
        try {
            await prisma.$transaction(async (tx) => {
                if (success) {
                    await tx.sugar.update({
                        where: { userId: targetUser.id },
                        data: { amount: { decrement: potential } },
                    });
                    await tx.sugar.update({
                        where: { userId },
                        data: { amount: { increment: potential } },
                    });
                    updateHouseSugar(targetUser.id, -potential);
                    updateHouseSugar(userId, potential);
                }
                thiefCtx.nextSealAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
                await tx.user.update({
                    where: { id: userId },
                    data: { lastStealAt: new Date() },
                });
            });
            return interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
        } catch (e: any) {
            console.error("Erreur lors du chapardage :", e);
            return interaction.editReply({
                content: `Oups... j'ai rencontré un problème en essayant de chaparder des sucreries. Réessaie plus tard ! ${Emojis.Snowflake}\n-# Pas d'inquiétude, **toutes les actions ont été annulées**.`,
            });
        }
    },
    async (interaction) => {
        const focused = interaction.options.getFocused(true);

        const query = String(focused?.value ?? '');
        const userId = interaction.user.id;
        const thiefCtx = await getPlayerCtx(userId);
        const userRange = getUserRangeSizeFrom(thiefCtx.items);

        if (!query.trim().length) {
            const choices = getSamples(userRange).map(r => ({ name: r.label, value: r.value }));
            return interaction.respond(choices);
        }

        const { startPrefix, endPrefix } = parseInputPrefixes(query);
        if (startPrefix) {
            const filtered = filterByPrefixes(getRanges(userRange), startPrefix, endPrefix);
            const top = filtered.slice(0, 25).map(r => ({ name: r.label, value: r.value }));
            if (top.length) return interaction.respond(top);
        }

        const exact = parseExactRange(query, userRange);
        if (exact) {
            const around: Range[] = [];
            for (let s = exact.start - 2; s <= exact.start + 2; s++) {
                const r = mkRange(s, userRange);
                if (r && r.value !== exact.value) around.push(r);
            }
            const list = [exact, ...around].slice(0, 25).map(r => ({ name: r.label, value: r.value }));
            return interaction.respond(list);
        }

        return interaction.respond(getSamples(userRange).map(r => ({ name: r.label, value: r.value })));
    }
)
