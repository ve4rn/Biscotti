import { CommandBuilder } from "../../../config/CommandBuilder.js";
import {
  PermissionFlagsBits,
  MessageFlags,
  SeparatorSpacingSize,
} from "discord.js";
import { BiscottiBuilder } from "../../../config/BiscottiBuilder.js";
import { isUserInDb, Emojis, clearEmptyInventory } from "../../../utils/main.js";
import { prisma } from "../../../config/Prisma.js";
import { Item } from "@prisma/client";
import {
  CuisineItemName,
  DessertId,
  DESSERT_ITEM_NAMES,
  INGREDIENT_ITEM_NAMES,
  IngredientName,
  SPECIAL_ITEM_NAMES,
  SpecialItemName,
  getCuisineItemDisplayName,
} from "../../../data/cuisine.js";
type UserInfoCacheEntry = {
  inDb: boolean;
  expiresAt: number;
  items: Item[];
};

const CACHE_TTL_MS = 3 * 60 * 1000;
const userInfoCache: Map<string, UserInfoCacheEntry> = new Map();
async function getCachedUserInfo(userId: string): Promise<UserInfoCacheEntry | null> {
  const entry = userInfoCache.get(userId);
  if (entry && entry.expiresAt > Date.now()) {
    return entry;
  }
  const inDb = await isUserInDb(userId);
  if (inDb) {
    await clearEmptyInventory(userId);
  }
  const items = inDb
    ? await prisma.item.findMany({
      where: { userId },
    })
    : [];
  const newEntry: UserInfoCacheEntry = {
    inDb,
    expiresAt: Date.now() + CACHE_TTL_MS,
    items
  };
  userInfoCache.set(userId, newEntry);
  return newEntry;
}

function getItemDisplayName(itemName: CuisineItemName): string {
  return getCuisineItemDisplayName(itemName);
}
function isIngredient(itemName: CuisineItemName): itemName is IngredientName {
  return INGREDIENT_ITEM_NAMES.includes(itemName as IngredientName);
}
function isDessert(itemName: CuisineItemName): itemName is DessertId {
  return DESSERT_ITEM_NAMES.includes(itemName as DessertId);
}
function isSpecialItem(itemName: CuisineItemName): itemName is SpecialItemName {
  return SPECIAL_ITEM_NAMES.includes(itemName as SpecialItemName);
}
function displayItem(item: Item): string {
  const displayName = getItemDisplayName(item.name as CuisineItemName);
  return `- ${displayName} x${item.quantity}`;
}
export default CommandBuilder({
  name: "cuisine",
  description: "Voir son inventaire de cuisine",
  permissions: [PermissionFlagsBits.SendMessages],
}, async (interaction) => {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const userCtx = await getCachedUserInfo(interaction.user.id);
  if (!userCtx || !userCtx.inDb) {
    return interaction.editReply({
      content: `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore de profil... Et si tu en créais un avec la commande \`/maison\` ? ${Emojis.Snowflake}`,
    });
  }
  const items = userCtx.items;
  if (items.length === 0) {
    return interaction.editReply({
      content: `Ton inventaire de cuisine est vide... Commence par récolter des ingrédients ou cuisiner des recettes ! ${Emojis.MagicSpatula}`,
    });
  }
  const ingredients = items.filter(i => isIngredient(i.name as CuisineItemName));
  const desserts = items.filter(i => isDessert(i.name as CuisineItemName));
  const specialItems = items.filter(i => isSpecialItem(i.name as CuisineItemName));
  const panel = new BiscottiBuilder()
    .addTextDisplayComponents(td => td.setContent("### Ma Cuisine"))
    .addSeparatorComponents(sp => sp.setDivider(true).setSpacing(SeparatorSpacingSize.Large))
    .addTextDisplayComponents(td => td.setContent(`**Ingrédients :**\n${ingredients.length > 0 ? ingredients.map(displayItem).join('\n') : '- Aucun ingrédient'}\n`))
    .addSeparatorComponents(sp => sp.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(td => td.setContent(`**Recettes :**\n${desserts.length > 0 ? desserts.map(displayItem).join('\n') : '- Aucune recette'}\n`))
    .addSeparatorComponents(sp => sp.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(td => td.setContent(`**Objets :**\n${specialItems.length > 0 ? specialItems.map(displayItem).join('\n') : '- Aucun objet'}\n`))
  await interaction.editReply({
    components: [panel],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  });
})
