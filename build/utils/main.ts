import {
  CommandBuilderOptions,
  Arg,
  LeafArg,
  SubcommandGroupArg,
  SubcommandArg
} from '../config/main.js'
import ConsoleMessage from '../config/ConsoleMessage.js';
import {
  SlashCommandBuilder,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
  PermissionsBitField,
  BitFieldResolvable,
  SlashCommandSubcommandBuilder,
} from 'discord.js';
import { prisma } from '../config/Prisma.js';
import { getFranceDayAnchorUTC } from './avent.js';

export function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function buildCommand(
  options: CommandBuilderOptions
): Promise<RESTPostAPIChatInputApplicationCommandsJSONBody> {
  const requiredProps: { key: keyof CommandBuilderOptions; type: string }[] = [
    { key: 'name', type: 'string' },
    { key: 'description', type: 'string' },
  ];
  requiredProps.forEach(({ key, type }) => {
    if (!(key in options)) {
      new ConsoleMessage('Warn', `Property '${key}' is missing.`);
    } else if (typeof options[key] !== type) {
      new ConsoleMessage(
        'Warn',
        `Property '${key}' must be of type '${type}'. (Received: ${typeof options[
        key
        ]})`
      );
    }
  });

  if (options.permissions?.length) {
    try {
      new PermissionsBitField(options.permissions as BitFieldResolvable<
        any,
        bigint
      >[]);
    } catch {
      new ConsoleMessage('Warn', "Property 'permissions' is invalid.");
    }
  }

  if ('cooldown' in options && typeof options.cooldown !== 'number') {
    new ConsoleMessage(
      'Warn',
      `Property 'cooldown' must be of type 'number'. (Received: ${typeof options.cooldown})`
    );
  }

  options.args?.forEach((arg, i) => {
    ['name', 'description'].forEach((prop) => {
      if (!(prop in arg)) {
        new ConsoleMessage(
          'Warn',
          `Property 'args[${i}].${prop}' is missing.`
        );
      } else {
        const value = prop === 'name' ? arg.name : arg.description;
        if (typeof value !== 'string') {
        new ConsoleMessage(
          'Warn',
          `Property 'args[${i}].${prop}' must be a string.`
        );
      }
      }
    });

    if ('choices' in arg && Array.isArray(arg.choices)) {
      arg.choices.forEach((ch, j) => {
        if (typeof ch.name !== 'string') {
          new ConsoleMessage(
            'Warn',
            `Property 'args[${i}].choices[${j}].name' must be a string.`
          );
        }
        if (
          typeof ch.value !== 'string' &&
          typeof ch.value !== 'number'
        ) {
          new ConsoleMessage(
            'Warn',
            `Property 'args[${i}].choices[${j}].value' must be string or number.`
          );
        }
      });
    }
  });

  const builder = new SlashCommandBuilder()
    .setName(options.name)
    .setDescription(options.description);

  if (options.permissions?.length) {
    const raw = PermissionsBitField.resolve(
      options.permissions as BitFieldResolvable<any, bigint>[]
    );
    builder.setDefaultMemberPermissions(raw.toString());
  }
  function applyLeafOption<
    T extends SlashCommandBuilder | SlashCommandSubcommandBuilder
  >(
    b: T,
    arg: LeafArg
  ): T {
    const required = arg.required ?? false;
    switch (arg.type) {
      case 'String':
        return b.addStringOption((opt: any) => {
          opt.setName(arg.name).setDescription(arg.description).setRequired(required);
          if ('autocomplete' in arg && arg.autocomplete) {
            opt.setAutocomplete(true);
          } else if ('choices' in arg && arg.choices) {
            opt.addChoices(...arg.choices.map(c => ({ name: c.name, value: String(c.value) })));
          }
          return opt;
        }) as T;

      case 'Integer':
        return b.addIntegerOption((opt: any) => {
          opt.setName(arg.name).setDescription(arg.description).setRequired(required);
          if ('autocomplete' in arg && arg.autocomplete) {
            opt.setAutocomplete(true);
          } else if ('choices' in arg && arg.choices) {
            opt.addChoices(...arg.choices.map(c => ({ name: c.name, value: Number(c.value) })));
          }
          return opt;
        }) as T;

      case 'Number':
        return b.addNumberOption((opt: any) => {
          opt.setName(arg.name).setDescription(arg.description).setRequired(required);
          if ('autocomplete' in arg && arg.autocomplete) {
            opt.setAutocomplete(true);
          } else if ('choices' in arg && arg.choices) {
            opt.addChoices(...arg.choices.map(c => ({ name: c.name, value: Number(c.value) })));
          }
          return opt;
        }) as T;

      case 'Boolean':
        return b.addBooleanOption((opt: any) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required)
        ) as T;

      case 'User':
        return b.addUserOption((opt: any) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required)
        ) as T;

      case 'Channel':
        return b.addChannelOption((opt: any) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required)
        ) as T;

      case 'Role':
        return b.addRoleOption((opt: any) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required)
        ) as T;

      case 'Mentionable':
        return b.addMentionableOption((opt: any) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required)
        ) as T;

      case 'Attachment':
        return b.addAttachmentOption((opt: any) =>
          opt.setName(arg.name).setDescription(arg.description).setRequired(required)
        ) as T;

      default:
        return b;
    }
  }

  options.args?.forEach((arg) => {
    if ((arg as SubcommandGroupArg).type === 'SubcommandGroup') {
      const grp = arg as SubcommandGroupArg;
      builder.addSubcommandGroup((group) => {
        group.setName(grp.name).setDescription(grp.description);
        grp.args.forEach((sub: SubcommandArg) => {
          group.addSubcommand((subBuilder) => {
            subBuilder
              .setName(sub.name)
              .setDescription(sub.description);
            sub.args?.forEach((leaf: LeafArg) => applyLeafOption(subBuilder, leaf));
            return subBuilder;
          });
        });
        return group;
      });
    } else if ((arg as SubcommandArg).type === 'Subcommand') {
      const sub = arg as SubcommandArg;
      builder.addSubcommand((subBuilder) => {
        subBuilder
          .setName(sub.name)
          .setDescription(sub.description);
        sub.args?.forEach((leaf: LeafArg) => applyLeafOption(subBuilder, leaf));
        return subBuilder;
      });
    } else {
      applyLeafOption(builder, arg as LeafArg);
    }
  });

  return builder.toJSON();
}
export function cleanText(text: string): string {
  text = text.replace(/[\u2018\u2019\u201C\u201D\u2014\u2013\u2026]/g, (m) => {
    switch (m) {
      case '\u2018':
      case '\u2019':
        return "'";
      case '\u201C':
      case '\u201D':
        return '"';
      case '\u2014':
      case '\u2013':
        return '-';
      case '\u2026':
        return '...';
      default:
        return m;
    }
  });

  text = text.replace(/[\u200B\u200C\u200D]/g, '');
  text = text.replace(/\r\n/g, '\n');
  text = text.replace(/[ \t]+\n/g, '\n');
  text = text.replace(/\n{3,}/g, '\n\n');

  return text.trim();
}
export async function isUserInDb(userId: string): Promise<boolean> {
  return Boolean(
    await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true }
    })
  );
};
export async function areAllUsersInDb(userIds: string[]): Promise<boolean> {
  if (userIds.length === 0) return false;

  const count = await prisma.user.count({
    where: { id: { in: userIds } }
  });

  return count === userIds.length;
}

function calcDailySugarFromLevel(level: number): number {
  if (level < 1) level = 1;
  const base = 1;
  const perLevel = 2;
  const reward = base + level * perLevel;
  return Math.min(reward, 40);
}
const sugarDaily = new Map<string, Date>();

export async function addSugarDaily(userId: string): Promise<void> {
  const todayAnchor = getFranceDayAnchorUTC();

  const lastGiven = sugarDaily.get(userId);
  if (lastGiven && lastGiven.getTime() === todayAnchor.getTime()) return;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      lastDailySugarAt: true,
      xp: { select: { level: true } },
    },
  });
  if (!user) return;
  if (user.lastDailySugarAt && user.lastDailySugarAt.getTime() === todayAnchor.getTime()) {
    sugarDaily.set(userId, todayAnchor);
    return;
  }

  const level = user.xp?.level ?? 1;
  const sugarToAdd = calcDailySugarFromLevel(level);

  await prisma.$transaction(async (tx) => {
    await tx.sugar.upsert({
      where: { userId },
      update: { amount: { increment: sugarToAdd } },
      create: { userId, amount: sugarToAdd },
    });

    await tx.user.update({
      where: { id: userId },
      data: { lastDailySugarAt: todayAnchor },
    });
  });

  sugarDaily.set(userId, todayAnchor);
}

export async function createUserInDb(userId: string) {

  const user = await prisma.user.upsert({
    where: { id: userId },
    create: {
      id: userId,
      sugar: {
        create: { amount: calcDailySugarFromLevel(1) }
      },
      lastDailySugarAt: getFranceDayAnchorUTC(),
      xp: {
        create: {
          xp: 0,
          level: 1,
          max: 155
        }
      },
      house: {
        create: {
          readyAt: new Date(Date.now() + 60 * 60 * 1000)
        }
      },
      ovenSlots: {
        create: [
          {
            index: 1,
            unlocked: true,
            state: "IDLE"
          },
          {
            index: 2,
            unlocked: false,
            state: "IDLE"
          },
          {
            index: 3,
            unlocked: false,
            state: "IDLE"
          }
        ]
      }
    },
    update: {}
  });

  return user;
}

export async function ensureUserInDb(userId: string): Promise<void> {
  const exists = await isUserInDb(userId);
  if (!exists) {
    await createUserInDb(userId);
  }
}
export function xpRequiredForLevel(level: number): number {
  return 5 * (level ** 2) + 50 * level + 100;
}
export async function clearEmptyInventory(userId: string): Promise<void> {
    try {
        const result = await prisma.item.deleteMany({
            where: {
                userId,
                OR: [
                    { quantity: 0 },
                    { expiresAt: { lt: new Date() } }
                ]
            },
        });

        console.log(`Suppression de ${result.count} item(s) avec quantité 0 pour l'utilisateur ${userId}.`);
    } catch (error) {
        console.error(`Erreur lors de la suppression des items de l'inventaire pour l'utilisateur ${userId}:`, error);
    }
}
export function applyXpGainOnce(
  currentXp: number,
  currentLevel: number,
  gainedXp: number
) {
  let xp = currentXp + gainedXp;
  let level = currentLevel;
  let max = xpRequiredForLevel(level);

  if (xp >= max) {
    xp = xp - max;
    level += 1;
    max = xpRequiredForLevel(level);
  }

  return {
    xp,
    level,
    max,
  };
}
const FIFTEEN_MIN = 15 * 60 * 1000;

export function blocksOf15m(durationMs: number): number {
  if (durationMs <= 0) return 0;
  return Math.ceil(durationMs / FIFTEEN_MIN);
}
export async function updateOvenStates(userId: string): Promise<void> {
  await prisma.ovenSlot.updateMany({
    where: { userId, state: "COOKING", finishesAt: { lte: new Date() } },
    data: { state: "READY" }
  });
}
export async function tryDebitSugar(userId: string, price: number): Promise<boolean> {
  const res = await prisma.sugar.updateMany({
    where: {
      userId,
      amount: { gte: price },
    },
    data: {
      amount: { decrement: price },
    },
  });

  return res.count === 1;
}
type RetryDbOptions = {
    retryDelayMs?: number;
    maxDurationMs?: number;
    maxRetries?: number;
};

export function retryDbWithTimeout<T>(
    fn: () => Promise<T>,
    options: RetryDbOptions = {}
): Promise<T> {
    const retryDelayMs = options.retryDelayMs ?? 30_000;
    const maxDurationMs = options.maxDurationMs ?? 10 * 60_000;
    const startedAt = Date.now();

    const inferredMaxRetries = Math.floor(maxDurationMs / retryDelayMs);
    const maxRetries = options.maxRetries ?? inferredMaxRetries;

    let attemptCount = 0;

    return new Promise<T>((resolve, reject) => {
        const attempt = async () => {
            attemptCount++;

            try {
                const result = await fn();
                return resolve(result);
            } catch (err: any) {
                const msg = String(err?.message ?? "");

                const isDbConnectionError =
                    msg.includes("P1001") ||
                    msg.includes("P1002") ||
                    msg.includes("ECONNREFUSED") ||
                    msg.includes("ETIMEDOUT") ||
                    msg.includes("ENOTFOUND") ||
                    msg.includes("ECONNRESET");

                if (!isDbConnectionError) {
                    return reject(err);
                }

                const elapsed = Date.now() - startedAt;

                if (elapsed >= maxDurationMs || attemptCount >= maxRetries) {
                    return reject(
                        new Error(
                            `Échec après ${attemptCount} tentative(s) et ${Math.round(
                                elapsed / 1000
                            )}s : impossible d'atteindre la DB. Dernière erreur: ${msg}`
                        )
                    );
                }

                console.warn(
                    `[retryDbWithTimeout] Erreur DB (${msg}). Tentative #${attemptCount} échouée. ` +
                    `Nouvel essai dans ${Math.round(retryDelayMs / 1000)}s...`
                );

                setTimeout(() => {
                    void attempt();
                }, retryDelayMs);
            }
        };

        void attempt();
    });
}

export enum Emojis {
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
  Santa = "<:santa:1441075963957084180>",
  Snowball = "<:snowball:1441785561106092142>",
  MalevolentMitt = "<:malevolent_mitt:1445834440440811532>",
  FrozenShield = "<:frozen_shield:1445844049855778826>"
}
