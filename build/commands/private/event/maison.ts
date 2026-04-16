import { CommandBuilder } from "../../../config/CommandBuilder.js";
import {
  PermissionFlagsBits,
  MessageFlags,
  SeparatorSpacingSize,
  User,
  ButtonStyle,
  ButtonInteraction
} from "discord.js";
import { BiscottiBuilder } from "../../../config/BiscottiBuilder.js";
import { ensureUserInDb, Emojis, addSugarDaily, blocksOf15m, clearEmptyInventory } from "../../../utils/main.js";
import { prisma } from "../../../config/Prisma.js";
import { getEffectiveOvenState, autoClaimIfMagicSpatula } from './fourneaux.js';
import { formatDiscordRelativeTime, getFranceDayAnchorUTC } from "../../../utils/time.js";
type HouseInfo = {
  userId: string;
  createdAt: Date;
  readyAt: Date;
};

function createPanelHouseNotReady(user: User, userHouse: HouseInfo) {
  const houseReadyIn = userHouse.readyAt.getTime() - Date.now();

  const price = blocksOf15m(houseReadyIn);

  const builder = new BiscottiBuilder()
    .addTextDisplayComponents(td => td.setContent("### Maison en construction"))
    .addSeparatorComponents(sp =>
      sp.setDivider(true).setSpacing(SeparatorSpacingSize.Large)
    )
    .addTextDisplayComponents(td =>
      td.setContent(
        `Ho ho ho, ${user} ! Les lutins m'ont soufflé que tu viens tout juste de **lancer la construction de ta maison** !\nElle sera prête dans ${formatDiscordRelativeTime(
          userHouse.readyAt
        )}, mais si tu veux aller plus vite, **tu peux glisser ${price}**${Emojis.Sugar} dans mes petites mains en pain d'épice... et ***pouf*** ! Les lutins accélèrent tout !`
      )
    )
    .addSeparatorComponents(sp =>
      sp.setDivider(false).setSpacing(SeparatorSpacingSize.Small)
    )
    .addSectionComponents(sc =>
      sc
        .addTextDisplayComponents(td =>
          td.setContent("_Passer la construction de ma maison_")
        )
        .setButtonAccessory(btn =>
          btn
            .setCustomId(`house:skip:${price}:${user.id}`)
            .setEmoji({ name: "barley_sugar", id: "1439208171905220608" })
            .setStyle(ButtonStyle.Secondary)
            .setLabel(`${price}`)
        )
    )
    .addMediaGalleryComponents(mg =>
      mg.addItems(item =>
        item
          .setURL(
            "https://media.discordapp.net/attachments/1436515410379018414/1439293514327396472/fond.png?ex=6919fe0a&is=6918ac8a&hm=acb183f27db3d8e813d4042ed7c375251810cdb583c71f009efc2fff82f28c7e&=&format=png&quality=lossless&width=1376&height=917"
          )
          .setDescription(
            "Maison de Noël avec, un feu de cheminée, un sapin et un chien qui dort sur le tapis devant le feu."
          )
      )
    );

  return builder;
}

export async function handleHouseSkip(interaction: ButtonInteraction) {
  if (!interaction.customId.startsWith("house:skip")) return;

  const parts = interaction.customId.split(":");
  const blocks = Number(parts[2]);
  const ownerId = parts[3];

  if (interaction.user.id !== ownerId) {
    return interaction.reply({
      content:
        "Ho ho ho, tu as l'air de vouloir jouer avec la maison de quelqu'un d'autre... Ce n'est pas très gentil !",
      flags: MessageFlags.Ephemeral
    });
  }

  const userHouse = await prisma.house.findUnique({
    where: { userId: ownerId }
  });

  if (!userHouse) {
    return interaction.reply({
      content:
        "Ho ho ho, ta maison semble introuvable dans mes registres... Es-tu sûr(e) d'avoir commencé sa construction ?",
      flags: MessageFlags.Ephemeral
    });
  }

  if (userHouse.readyAt.getTime() <= Date.now()) {
    return interaction.reply({
      content:
        "Ho ho ho, ta maison est déjà prête ! Tu peux revenir la visiter avec la commande `/maison` !",
      flags: MessageFlags.Ephemeral
    });
  }

  const userSugar = await prisma.sugar.findUnique({
    where: { userId: ownerId }
  });

  const requiredSugar = blocks;
  if (!userSugar || userSugar.amount < requiredSugar) {
    return interaction.reply({
      content: `Ho ho ho, il me semble que tu n'as pas assez de sucre pour accélérer la construction de ta maison ! Il te faut \`${requiredSugar}\` ${Emojis.Sugar}, mais tu n'en as que \`${userSugar ? userSugar.amount : 0
        }\` !`,
      flags: MessageFlags.Ephemeral
    });
  }

  await prisma.sugar.update({
    where: { userId: ownerId },
    data: { amount: { decrement: requiredSugar } }
  });


  await prisma.house.update({
    where: { userId: ownerId },
    data: { readyAt: new Date() }
  });
  clearUserInfoCache(ownerId);

  return interaction.reply({
    content: `Ho ho ho ! Grâce à tes ${requiredSugar} ${Emojis.Sugar}, ta maison est maintenant prête ! Reviens vite me voir avec la commande \`/maison\` pour découvrir ton chez-toi !`,
    flags: MessageFlags.Ephemeral
  });
}

type UserInfo = {
  house: {
    createdAt: Date;
    userId: string;
    readyAt: Date;
  } | null;
  sugar: {
    userId: string;
    amount: number;
    updatedAt: Date;
  } | null;
  xp: {
    userId: string;
    xp: number;
    updatedAt: Date;
    level: number;
    max: number;
  } | null;
  contributions: {
    createdAt: Date;
    id: string;
    userId: string;
    day: Date;
    amountPN: number;
  }[];
  ovenSlots: {
    createdAt: Date;
    id: string;
    userId: string;
    updatedAt: Date;
    index: number;
    unlocked: boolean;
    state: "IDLE" | "COOKING" | "READY";
    recipeName: string | null;
    startedAt: Date | null;
    finishesAt: Date | null;
  }[];
  protectionExpiresAt: Date | null;
};

type OvenSlotInfo = UserInfo["ovenSlots"][number];

const CACHE_TTL_MS = 3 * 60 * 1000;

type UserInfoCacheEntry = {
  expiresAt: number;
  data: UserInfo | null;
};

const userInfoCache = new Map<string, UserInfoCacheEntry>();
function clearUserInfoCache(userId: string) {
  userInfoCache.delete(userId);
}
async function getCachedUserInfo(userId: string): Promise<UserInfo | null> {
  const cached = userInfoCache.get(userId);
  const now = Date.now();

  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  await addSugarDaily(userId);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      house: true,
      sugar: true,
      xp: true,
      ovenSlots: true,
      contributions: true,
      items: { where: { name: { in: ["frozen_shield"] } } }
    }
  });
  const data: UserInfo | null = user
    ? {
      house: user.house,
      sugar: user.sugar,
      xp: user.xp,
      ovenSlots: user.ovenSlots,
      contributions: user.contributions,
      protectionExpiresAt: user.items.length > 0 ? user.items[0].expiresAt : null
    }
    : null;

  userInfoCache.set(userId, {
    expiresAt: now + CACHE_TTL_MS,
    data
  });

  return data;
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

export function updateHouseOven(
  userId: string,
  ovenIndex: number,
  ovenData: Partial<OvenSlotInfo>
) {
  const entry = getLiveCacheEntry(userId);
  if (!entry) return;
  const oven = entry.data?.ovenSlots.find(ov => ov.index === ovenIndex);
  if (!oven) return;

  Object.assign(oven, ovenData);
}
export function updateHouseSugar(
  userId: string,
  price: number,
) {
  const entry = getLiveCacheEntry(userId);
  if (!entry) return;
  if (!entry.data?.sugar) return;
  Object.assign(entry.data.sugar, { amount: entry.data.sugar.amount + price });
}
export function updateHouseXp(
  userId: string,
  xpData: Partial<UserInfo["xp"]>
) {
  const entry = getLiveCacheEntry(userId);
  if (!entry) return;
  if (!entry.data?.xp) return;
  Object.assign(entry.data.xp, xpData);
}

function createPanelHouse(user: User, userInfo: UserInfo) {
  const MAX_SLOTS = 3;
  const unlockedSlots = userInfo.ovenSlots.filter(s => s.unlocked).length;
  const sugarAmount = userInfo.sugar?.amount ?? 0;

  const todayAnchor = getFranceDayAnchorUTC();
  const contributionsToday = userInfo.contributions.filter(c => {
    const anchorFR = getFranceDayAnchorUTC(new Date(c.day));
    return anchorFR.getTime() === todayAnchor.getTime();
  });



  const pnToday = contributionsToday.reduce(
    (acc, c) => acc + c.amountPN,
    0
  );
  const pnTotal = userInfo.contributions.reduce(
    (acc, c) => acc + c.amountPN,
    0
  );

  const level = userInfo.xp?.level ?? 1;
  const xp = userInfo.xp?.xp ?? 0;
  const maxXp = userInfo.xp?.max ?? 155;

  const ovenSlotsReady = userInfo.ovenSlots.filter(
    s => getEffectiveOvenState(s) === "READY"
  ).length;
  const ovenSlotsCooking = userInfo.ovenSlots.filter(
    s => getEffectiveOvenState(s) === "COOKING"
  ).length;
  const allOvenAreCooking = ovenSlotsCooking > 0 && ovenSlotsCooking === unlockedSlots;

  const anyCooking = ovenSlotsCooking > 0;

  const displayMessage =
    ovenSlotsReady > 0
      ? `Re-bon retour chez toi, ${user} ! ${Emojis.Snowflake}
Les lutins courent partout : ils m'ont dit que ${ovenSlotsReady > 1
        ? `${ovenSlotsReady} préparations t'attendent `
        : "une préparation t'attend"
      } déjà dans ${unlockedSlots > 1 ? "tes fours" : "ton four"} !
Va vite les récupérer avec \`/fourneaux\` avant qu'un renne ne mette la patte dessus`
      : allOvenAreCooking
        ? `Re-bon retour chez toi, ${user} ! ${Emojis.Snowflake}
${unlockedSlots > 1 ? "Tes" : "Ton"} ${unlockedSlots} ${unlockedSlots > 1 ? "fours sont" : "four est"} en pleine activité, les lutins s'affairent pour préparer de délicieuses recettes !
Tu peux vérifier leur avancement avec la commande \`/fourneaux\``
        : anyCooking
          ? `Re-bon retour chez toi, ${user} ! ${Emojis.Snowflake}
Certaines recettes sont déjà en préparation dans tes fours, mais rien n'est encore prêt à être récupéré.
Tu peux surveiller tout ça avec la commande \`/fourneaux\`.`
          : `Bienvenue chez toi, ${user} !
Ta petite maison embaume la cannelle et les biscuits chauds... Les lutins disent que tout est calme pour le moment ${Emojis.Cookie}
Si tu veux remplir ton four de douceurs, pense à utiliser la commande \`/preparer\` pour lancer tes préparations !`;

  const builder = new BiscottiBuilder()
    .addTextDisplayComponents(td => td.setContent("### Ma maison"))
    .addSeparatorComponents(sp =>
      sp.setDivider(true).setSpacing(SeparatorSpacingSize.Large)
    )
    .addTextDisplayComponents(td => td.setContent(displayMessage))
    .addSeparatorComponents(sp =>
      sp.setDivider(false).setSpacing(SeparatorSpacingSize.Small)
    )
  const expireShield = userInfo.protectionExpiresAt ? userInfo.protectionExpiresAt.getTime() : null;
  if (expireShield && expireShield > Date.now()) {
    builder.addTextDisplayComponents(td =>
      td.setContent(`Votre maison est protégé contre les chapardeurs, la protection expire ${formatDiscordRelativeTime(expireShield)} ${Emojis.FrozenShield}`)
    )
    builder.addSeparatorComponents(sp =>
      sp.setDivider(false).setSpacing(SeparatorSpacingSize.Small)
    )
  }
  builder.addTextDisplayComponents(td =>
    td.setContent(
      [
        "**Experience**",
        `Niveau ${level} - \`${xp}/${maxXp}\` XP`,
        "",
        "**Fours**",
        `Slots débloqués: \`${unlockedSlots}/${MAX_SLOTS}\``,
        "",
        "**Sucre**",
        `Tu as \`${sugarAmount}\` ${Emojis.Sugar} !`,
        "",
        "**Contributions au Père Noël**",
        `Aujourd'hui : \`${pnToday}\` ${Emojis.Snowflake} | Total : \`${pnTotal}\` ${Emojis.Snowflake}`
      ].join("\n")
    )
  )
    .addMediaGalleryComponents(mg =>
      mg.addItems(item =>
        item
          .setURL(
            "https://media.discordapp.net/attachments/1436515410379018414/1439293514327396472/fond.png?ex=6919fe0a&is=6918ac8a&hm=acb183f27db3d8e813d4042ed7c375251810cdb583c71f009efc2fff82f28c7e&=&format=png&quality=lossless&width=1376&height=917"
          )
          .setDescription(
            "Maison de Noël avec, un feu de cheminée, un sapin et un chien qui dort sur le tapis devant le feu."
          )
      )
    );

  return builder;
}

export default CommandBuilder(
  {
    name: "maison",
    description: "Affiche ta maison actuelle.",
    cooldown: 10,
    permissions: [PermissionFlagsBits.SendMessages]
  },
  async interaction => {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const userId = interaction.user.id;

    await ensureUserInDb(userId);
    await clearEmptyInventory(userId);
    await autoClaimIfMagicSpatula(userId);
    const userInfo = await getCachedUserInfo(userId);

    if (!userInfo || !userInfo.house) {
      return interaction.editReply({
        content:
          "Le Père Noël me fait une blague... Il ne me donne pas l'information de ta maison !"
      });
    }

    const userHouse = userInfo.house;
    const houseReady = userHouse.readyAt.getTime() <= Date.now();

    if (!houseReady) {
      const panel = createPanelHouseNotReady(interaction.user, {
        userId: userHouse.userId,
        createdAt: userHouse.createdAt,
        readyAt: userHouse.readyAt
      });

      return interaction.editReply({
        components: [panel],
        flags: MessageFlags.IsComponentsV2 || MessageFlags.Ephemeral
      });
    }

    const panel = createPanelHouse(interaction.user, userInfo);

    return interaction.editReply({
      components: [panel],
      flags: MessageFlags.IsComponentsV2 || MessageFlags.Ephemeral
    });
  }
);
