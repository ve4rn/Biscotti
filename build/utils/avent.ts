import { Client, TextChannel, ContainerBuilder, SeparatorSpacingSize, MessageFlags, WebhookClient, ActionRowBuilder, ButtonBuilder, ButtonStyle, ButtonInteraction } from "discord.js";
import { prisma } from "../config/Prisma.js";
import { applyXpGainOnce, isUserInDb, retryDbWithTimeout } from './main.js';
import { updateHouseSugar, updateHouseXp } from '../commands/private/event/maison.js';
import { addItemToCache } from '../commands/private/event/preparer.js';
const FR_TIMEZONE = "Europe/Paris";
const AVENT_MESSAGE_ID = "1444826569695690773";
enum Emojis {
  Sugar = "<:barley_sugar:1439208171905220608>",
  Chocolate = "<:chocolate:1439206585279971348>",
  Cookie = "<:cookie:1439229208948772864>",
  Egg = "<:egg:1439206871474110474>",
  FrozenHourglass = "<:frozen_hourglass:1439229131244966049>",
  Mitt = "<:mitt:1439229042376048692>",
  Milk = "<:milk:1439229866213118032>",
  YuleLog = "<:yule_log:1439209445518348328>",
  Butter = "<:butter:1439206661897060402>",
  Snowflake = "<:snowflake:1439256608357224569>",
  Gift = "<:gift:1439256478807625890>",
  ChocoYuleLog = "<:choco_yule_log:1439600462486704210>",
  FestiveBook = "<:festive_book:1440393995997020231>",
  Magret = "<:magret:1439600600147824702>",
  FoieGras = "<:foie_gras:1439600543013146758>",
  DuckLiver = "<:duck_liver:1439600272304377867>",
  MagicSpatula = "<:magic_spatula:1440389820680503417>",
  AncientBook = "<:ancient_book:1440393896692814044>",
  DivineYuleLog = "<:divine_yule_log:1440401100107812914>",
  AncientNougat = "<:ancient_nougat:1440401780713324585>",
  DuckConfit = "<:duck_confit:1440401626287440094>",
  SnowyTruffle = "<:snowy_truffle:1440401710639218709>",
  GardenGnome = "<:garden_gnome:1440429084747497574>",
  Santa = "<:santa:1441075963957084180>"
}

function getFranceLocalDate(date = new Date()): Date {
    return new Date(date.toLocaleString("en-US", { timeZone: FR_TIMEZONE }));
}
function isMidnightInFrance(date: Date): boolean {
    const paris = new Date(
        date.toLocaleString("en-US", { timeZone: "Europe/Paris" })
    );

    return (
        paris.getHours() === 0 &&
        paris.getMinutes() === 0
    );
}
export function getFranceDayAnchorUTC(date = new Date()): Date {
    const fr = getFranceLocalDate(date);
    return new Date(Date.UTC(fr.getFullYear(), fr.getMonth(), fr.getDate()));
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
function createAvenPanel(
    dayNumber: number
): ContainerBuilder {
    const rows: ActionRowBuilder<ButtonBuilder>[] = [];
    for (let i = 0; i < 5; i++) {
        const row = new ActionRowBuilder<ButtonBuilder>();
        for (let j = 0; j < 5; j++) {
            const doorNumber = i * 5 + j + 1;
            const button = new ButtonBuilder()
                .setCustomId(`avent_door_${doorNumber}`)
            if (doorNumber > dayNumber) {
                button.setDisabled(true);
                button.setStyle(ButtonStyle.Secondary);
                button.setLabel(`${doorNumber}`);
            } else if (doorNumber === dayNumber) {
                button.setStyle(ButtonStyle.Primary);
                button.setLabel(`${doorNumber}`);
            } else {
                button.setStyle(ButtonStyle.Secondary);
                button.setLabel(`${doorNumber}`);
            }
            row.addComponents(button);
        }
        rows.push(row);
    }
    return new ContainerBuilder()
        .setAccentColor(0xde4321)
        .addSectionComponents(sc =>
            sc.setThumbnailAccessory(tb => tb.setURL("https://media.discordapp.net/attachments/1436515410379018414/1441045618561646694/calendar.png?ex=69205dd0&is=691f0c50&hm=4b7ec87252dc6dd621ca3e8a3d1ac8488a919978dd27338486bf960a7135772b&=&format=png&quality=lossless&width=960&height=960"))
                .addTextDisplayComponents(td => td.setContent(`### Calendrier de l'Avent - Jour ${dayNumber}`))
        )
        .addSeparatorComponents(sep => sep.setSpacing(SeparatorSpacingSize.Small).setDivider(true))
        .addActionRowComponents(rows);
}
type IngredientName = "egg" | "chocolate" | "milk" | "butter" | "duck_liver";
export type AventAward =
    | { kind: "ingredient"; name: IngredientName; amount: number }
    | { kind: "xp"; amount: number }
    | { kind: "sugar"; amount: number };
export type AventDay = {
    top: number;
    topAwards: AventAward[];
    belowAwards: AventAward[];
}
export const calendar: Record<number, AventDay> = {
    1: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    3: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    5: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    7: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    9: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    11: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    13: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    15: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    17: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    19: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    21: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    23: { top: 200, topAwards: [{ kind: "sugar", amount: 3 }, { kind: "sugar", amount: 4 }, { kind: "sugar", amount: 5 }], belowAwards: [{ kind: "sugar", amount: 1 }] },

    2: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "butter", amount: 3 }, { kind: "ingredient", name: "egg", amount: 3 }, { kind: "ingredient", name: "milk", amount: 3 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    4: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "chocolate", amount: 1 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    6: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "butter", amount: 3 }, { kind: "ingredient", name: "egg", amount: 3 }, { kind: "ingredient", name: "milk", amount: 3 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    8: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "chocolate", amount: 1 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    10: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "butter", amount: 3 }, { kind: "ingredient", name: "egg", amount: 3 }, { kind: "ingredient", name: "milk", amount: 3 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    12: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "chocolate", amount: 1 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    14: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "butter", amount: 3 }, { kind: "ingredient", name: "egg", amount: 3 }, { kind: "ingredient", name: "milk", amount: 3 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    16: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "chocolate", amount: 1 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    18: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "butter", amount: 3 }, { kind: "ingredient", name: "egg", amount: 3 }, { kind: "ingredient", name: "milk", amount: 3 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    20: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "chocolate", amount: 1 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    22: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "butter", amount: 3 }, { kind: "ingredient", name: "egg", amount: 3 }, { kind: "ingredient", name: "milk", amount: 3 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
    24: { top: 10, topAwards: [{ kind: "xp", amount: 3 }, { kind: "sugar", amount: 3 }, { kind: "ingredient", name: "chocolate", amount: 1 }], belowAwards: [{ kind: "sugar", amount: 1 }] },
}
function isIngredient(name: string): name is "ingredient" {
    return name == "ingredient";
}
function isXp(name: string): name is "xp" {
    return name === "xp";
}
function isSugar(name: string): name is "sugar" {
    return name === "sugar";
}
const ERROR_MAP = {
    NO_AVENT_DAY: `OH ! Il semblerait qu'il n'y ait pas de porte du calendrier de l'Avent pour ce jour. ${Emojis.Gift}`,
    DOOR_NOT_YET_AVAILABLE: `*Des lutins te chuchotent à l'oreille que cette porte n'est pas encore disponible...*`,
    DOOR_ALREADY_CLAIMED: `Il y a eu un bug et tu n'as pas pu réclamer ta.. non, je plaisante ! Tu as déjà réclamé cette porte du calendrier de l'Avent ! ${Emojis.Santa}`,
    NO_XP_FOUND: `Cette erreur n'aurait jamais dû se produire ! Aucune donnée d'XP trouvée pour ton compte. Veuillez contacter un administrateur. ${Emojis.Santa}`,
}
async function getAventAward(
    userId: string,
    dayNumber: number,
    rank: number,
    todayFR: Date
): Promise<AventAward> {
    const day = calendar[dayNumber];
    if (!day) throw new Error("NO_AVENT_DAY");
    const awards = rank <= day.top ? day.topAwards : day.belowAwards;
    const isTop1 = rank === 1;
    const multiplier = isTop1 ? 2 : 1;
    const choosenAward = awards[Math.floor(Math.random() * awards.length)];
    if (isIngredient(choosenAward.kind) && choosenAward.kind === "ingredient") {
        try {
            await prisma.item.upsert({
                where: { userId_name: { userId: userId, name: choosenAward.name } },
                update: { quantity: { increment: choosenAward.amount*multiplier } },
                create: { userId: userId, name: choosenAward.name, quantity: choosenAward.amount*multiplier }
            })
        } catch (e: any) {
            throw e;
        }
    } else if (isXp(choosenAward.kind)) {
        try {
            await prisma.$transaction(async (tx) => {
                const user = await tx.userXp.findUnique({
                    where: { userId: userId }
                })
                if (!user) throw new Error("NO_XP_FOUND");
                const { level, xp, max } = applyXpGainOnce(user.xp, user.level, choosenAward.amount*multiplier);
                await tx.userXp.update({
                    where: { userId: userId },
                    data: { xp, level, max }
                })
                updateHouseXp(userId, { xp, level, max });
            })

        } catch (e: any) {
            throw e;
        }
    } else if (isSugar(choosenAward.kind)) {
        try {
            await prisma.sugar.update({
                where: { userId: userId },
                data: { amount: { increment: choosenAward.amount*multiplier } }
            })
            updateHouseSugar(userId, choosenAward.amount*multiplier);
        } catch (e: any) {
            throw e;
        }
    }
    await prisma.user.update({
        where: { id: userId },
        data: { lastAventClaim: todayFR }
    })
    return {...choosenAward, amount: choosenAward.amount*multiplier };
}
const displayItemNames: Record<string, string> = {
    milk: "Lait frais",
    egg: "Œuf fermier",
    butter: "Beurre doux",
    chocolate: "Chocolat noir",
    duck_liver: "Foie de canard",
    festive_recipe_book: "Livre de Recettes Festives",
    ancient_recipe_book: "Ancien Livre de Recettes",
    garden_gnome: "Nain de jardin",
    frozen_hourglass: "Sablier Givré",
    mitt: "Gant de cuisine enchanté",
    magic_spatula: "Spatule Magique",
    cookie: "Cookie fondant",
    yule_log: "Bûche de Noël",
    choco_yule_log: "Bûche au chocolat",
    foie_gras: "Foie gras",
    magret: "Magret de canard",
    duck_confit: "Confit de canard",
    ancient_nougat: "Nougat des anciens",
    divine_yule_log: "Bûche divine",
    snowy_truffle: "Truffe enneigée",
}
function getItemDisplayName(itemName: string): string {
    return displayItemNames[itemName];
}
type AventAntispamReason =
  | "no_db"
  | "prev_day"
  | "already_claimed"
  | "no_contribution"
  | "locked";

type AventAntispamLock = {
  endAt: number;
  reason: AventAntispamReason;
};

const antispamLock = new Map<string, AventAntispamLock>();
export async function claimAventDoor(interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith('avent_door_')) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const userSpam = antispamLock.get(interaction.user.id);
    if (userSpam) {
        const now = Date.now();
        if (userSpam.endAt && userSpam.endAt > now) {
            const fmt = (ts: number) => `<t:${Math.floor(ts / 1000)}:R>`;
            let message: string = "";
            if (userSpam.reason === "no_db") {
                message = `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore de profil... Et si tu en créais un avec la commande \`/maison\` ? ${Emojis.Snowflake}\n\nTu peux réessayer ${fmt(userSpam.endAt)}.`;
            } else if (userSpam.reason === "prev_day") {
                message = `*Biscotti te gronde*\nTu ne peux pas réclamer la case des jours précédents ! ${Emojis.Santa}\n\nTu peux réessayer ${fmt(userSpam.endAt)}`;
            } else if (userSpam.reason === "already_claimed") {
                message = `Il y a eu un bug et tu n'as pas pu réclamer ta.. non, je plaisante ! Tu as déjà réclamé cette porte du calendrier de l'Avent ! ${Emojis.Santa}`;
            } else if (userSpam.reason === "no_contribution") {
                message = `Alors comme ça, tu veux réclamer une case sans avoir contribué la veille ? ${Emojis.GardenGnome}`;
            } else if (userSpam.reason === "locked") {
                message = `*Des lutins te chuchotent à l'oreille que cette porte n'a pas été débloquée*`;
            }
            return await interaction.editReply({
                content: message,
            })
        } else {
            antispamLock.delete(interaction.user.id);
        }
    }
    const doorNumber = parseInt(interaction.customId.split('_')[2], 10);
    const userId = interaction.user.id;

    const now = new Date();
    const firstDecemberFR = getFranceFirstDecemberAnchorUTC(now);
    const todayFR = getFranceDayAnchorUTC(now);
    const tomorrowFR = new Date(todayFR.getTime() + 24 * 60 * 60 * 1000);

    const dayIndex = distanceInDaysUTC(firstDecemberFR, todayFR);
    const dayNumber = dayIndex + 1;
    if (doorNumber < dayNumber) {
        antispamLock.set(userId, {
            endAt: Date.now() + 5 * 60 * 1000,
            reason: "prev_day"
        });
        return await interaction.editReply({
            content: `*Biscotti te gronde*\nTu ne peux pas réclamer la case des jours précédents ! ${Emojis.Santa}`,
        })
    }
    if (!(await isUserInDb(userId))) {
        antispamLock.set(userId, {
            endAt: Date.now() + 5 * 60 * 1000,
            reason: "no_db"
        });
        return await interaction.editReply({
            content: `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore de profil... Et si tu en créais un avec la commande \`/maison\` ? ${Emojis.Snowflake}`,
        });
    }
    if (doorNumber === 25) {
        return await interaction.editReply({
            content: "Cette porte n'est pas disponible. Joyeux Noël à toi ! 🎄🎅✨",
        })
    }
    const user = await prisma.user.findUnique({
        where: { id: userId }
    });
    if (!user) return await interaction.editReply({ content: "Oh oh, je n'ai pas pu trouver ton compte. Veuillez contacter un administrateur." });

    if (user.lastAventClaim && user.lastAventClaim.getTime() >= todayFR.getTime()) {
        antispamLock.set(userId, {
            endAt: tomorrowFR.getTime(),
            reason: "already_claimed"
        });
        return await interaction.editReply({
            content: `Il y a eu un bug et tu n'as pas pu réclamer ta.. non, je plaisante ! Tu as déjà réclamé cette porte du calendrier de l'Avent ! ${Emojis.Santa}`,
        });
    }

    const yesterdayFR = new Date(todayFR.getTime() - 24 * 60 * 60 * 1000);

    const contributionsYesterday = await prisma.pnContribution.findMany({
        where: {
            day: {
                gte: yesterdayFR,
                lt: todayFR
            }
        },
        orderBy: { amountPN: 'desc' }
    });
    const userRank = contributionsYesterday.length > 0
        ? contributionsYesterday.findIndex(c => c.userId === userId) + 1
        : 0;

    if (userRank === 0 && doorNumber > 1) {
        antispamLock.set(userId, {
            endAt: tomorrowFR.getTime(),
            reason: "no_contribution"
        });
        return await interaction.editReply({
            content: `Alors comme ça, tu veux réclamer une case sans avoir contribué la veille ? ${Emojis.GardenGnome}`,
        })
    }
    const yesterDayContribution = await prisma.pointsNoel.findUnique({
        where: { day: yesterdayFR}
    })
    if (yesterDayContribution && yesterDayContribution.currentPN < yesterDayContribution.targetPN) {
        antispamLock.set(userId, {
            endAt: tomorrowFR.getTime(),
            reason: "locked"
        });
        return await interaction.editReply({
            content: `*Des lutins te chuchotent à l'oreille que cette porte n'a pas été débloquée*`,
        })
    }
    try {
        const award = await getAventAward(userId, doorNumber, userRank, todayFR);
        let awardMessage = "";
        if (isIngredient(award.kind) && award.kind === "ingredient") {
            awardMessage = `Tu as reçu **${award.amount} x ${getItemDisplayName(award.name)}** ! ${Emojis.Gift}`;
            addItemToCache(userId, award.name, award.amount);
        } else if (isXp(award.kind)) {
            awardMessage = `Tu as gagné **${award.amount} XP** ! ${Emojis.Snowflake}`;
        } else if (isSugar(award.kind)) {
            awardMessage = `Tu as obtenu **${award.amount} sucres d'orge** ! ${Emojis.Sugar}`;
        }
        return await interaction.editReply({
            content: awardMessage
        });
    } catch (e: any) {
        const errorMessage = ERROR_MAP[e.message as keyof typeof ERROR_MAP] || "Une erreur inconnue est survenue.";
        return await interaction.editReply({
            content: errorMessage,
        });
    }
}
async function ensureAventMessage(client: Client, channelId: string) {
    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased() || !(channel instanceof TextChannel)) {
        return;
    }
    const now = new Date();

    const firstDecemberFR = getFranceFirstDecemberAnchorUTC(now);
    const todayFR = getFranceDayAnchorUTC(now);

    const dayIndex = distanceInDaysUTC(firstDecemberFR, todayFR);
    const avent = createAvenPanel(dayIndex + 1);

    const existing = await channel.messages.fetch(AVENT_MESSAGE_ID);
    if (existing) {
        await existing.edit({
            components: [avent],
            flags: MessageFlags.IsComponentsV2
        });
    } else {
        await channel.send({
            components: [avent],
            flags: MessageFlags.IsComponentsV2
        });
    }
}
export async function aventInterval(client: Client, channelId: string) {
    await retryDbWithTimeout(async () => await ensureAventMessage(client, channelId));
    setInterval(async () => {
        const now = new Date();
        if (isMidnightInFrance(now)) {
            antispamLock.clear();
            await retryDbWithTimeout(async () => await ensureAventMessage(client, channelId));
        }
    }, 60 * 1000);
}
