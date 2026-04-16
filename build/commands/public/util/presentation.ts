import { CommandBuilder } from "../../../config/CommandBuilder.js";
import { 
    PermissionFlagsBits, 
    MessageFlags, 
    SeparatorSpacingSize, 
    StringSelectMenuBuilder, 
    StringSelectMenuInteraction 
} from "discord.js";
import { BiscottiBuilder } from "../../../config/BiscottiBuilder.js";
import { Emojis } from "../../../utils/main.js";
import { calendar, AventAward, AventDay } from '../../../utils/avent.js';
type PresentationSection = {
    label: string;
    value: string;
    emoji: string;
}
type GroupedAventDay = {
    days: number[];
    top: number;
    topAwards: AventAward[];
    belowAwards: AventAward[];
};
function normalizeAwards(awards: AventAward[]): AventAward[] {
    return [...awards].sort((a, b) => {
        if (a.kind !== b.kind) {
            return a.kind < b.kind ? -1 : 1;
        }

        if (a.kind === "ingredient" && b.kind === "ingredient") {
            if (a.name !== b.name) {
                return a.name < b.name ? -1 : 1;
            }
        }

        return a.amount - b.amount;
    });
}

type DessertName =
  | "cookie"
  | "yule_log"
  | "choco_yule_log"
  | "foie_gras"
  | "magret"
  | "duck_confit"
  | "ancient_nougat"
  | "divine_yule_log"
  | "snowy_truffle";

type IngredientName = "egg" | "chocolate" | "milk" | "butter" | "duck_liver";
type SpecialItemName =
  | "magic_spatula"
  | "ancient_recipe_book"
  | "frozen_hourglass"
  | "festive_recipe_book"
  | "mitt"
  | "garden_gnome"
  | "malevolent_mitt"
  | "frozen_shield";

type CuisineItemName = DessertName | IngredientName | SpecialItemName;
const displayItemNames: Record<string, string> = {
    milk: `${Emojis.Milk}`,
    egg: `${Emojis.Egg}`,
    butter: `${Emojis.Butter}`,
    chocolate: `${Emojis.Chocolate}`,
    duck_liver: `${Emojis.DuckLiver}`,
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
function getItemDisplayName(itemName: CuisineItemName): string {
  return displayItemNames[itemName];
}

function groupAventDays(
    calendar: Record<number, AventDay>
): GroupedAventDay[] {
    const groups = new Map<string, GroupedAventDay>();

    for (const [dayStr, aventDay] of Object.entries(calendar)) {
        const day = Number(dayStr);

        const normalizedTopAwards = normalizeAwards(aventDay.topAwards);
        const normalizedBelowAwards = normalizeAwards(aventDay.belowAwards);

        const key = JSON.stringify({
            top: aventDay.top,
            topAwards: normalizedTopAwards,
            belowAwards: normalizedBelowAwards,
        });

        const existing = groups.get(key);
        if (existing) {
            existing.days.push(day);
        } else {
            groups.set(key, {
                days: [day],
                top: aventDay.top,
                topAwards: normalizedTopAwards,
                belowAwards: normalizedBelowAwards,
            });
        }
    }

    const result = Array.from(groups.values()).map(g => ({
        ...g,
        days: g.days.sort((a, b) => a - b),
    }));

    result.sort((a, b) => a.days[0] - b.days[0]);

    return result;
}
const grouped = groupAventDays(calendar);

function formatAward(a: AventAward): string {
    if (a.kind === "sugar") return `${a.amount} ${Emojis.Sugar}`;
    if (a.kind === "xp") return `${a.amount} XP`;
    if (a.kind === "ingredient") return `${a.amount}x ${getItemDisplayName(a.name)}`;
    return "";
}

const fields = grouped.map(group => {
    const daysLabel =
        group.days.length === 1
            ? `Jour ${group.days[0]}`
            : `Jours ${group.days.map(d => `\`${d}\``).join("/")}`;

    const topRewardsText = group.topAwards
        .map(formatAward)
        .join(" / ");

    const belowRewardsText = group.belowAwards
        .map(formatAward)
        .join(" / ");

    const valueLines = group.top === 200 ? [
        `${topRewardsText}`
    ] : [
        `Top **${group.top}** : ${topRewardsText}`,
        `En dessous : ${belowRewardsText}`,
    ];

    return {
        name: daysLabel,
        value: valueLines.join("\n"),
        inline: false,
    };
});

const presentationSections: PresentationSection[] = [
    { label: "Evenement", value: "base", emoji: "🍬" },
    { label: "Sa Maison", value: "house", emoji: "🏠" },
    { label: "Ses Fourneaux", value: "oven", emoji: "🔥" },
    { label: "Calendrier & Contributions", value: "calendar", emoji: "🎅" },
    { label: "Les Recettes", value: "recipes", emoji: "📜" },
    { label: "Ses Niveaux", value: "levels", emoji: "⭐" },
    { label: "Ses items Spéciaux", value: "special_items", emoji: "🎁" },
]
type HelpSectionKey = typeof presentationSections[number]['value'];
type DessertId =
    | "cookie"
    | "yule_log"
    | "choco_yule_log"
    | "foie_gras"
    | "magret"
    | "duck_confit"
    | "ancient_nougat"
    | "divine_yule_log"
    | "snowy_truffle";


type DessertRecipe = {
    emoji: string;
    id: DessertId;
    name: string;
    ingredients: Partial<Record<IngredientName, number>>;
    durationMs: number;
    xp: number;
    requiresFestiveBook?: boolean;
    requiresAncientBook?: boolean;
}
const DESSERT_RECIPES: DessertRecipe[] = [
    {
        emoji: `${Emojis.Cookie}`,
        id: "cookie",
        name: "Cookie fondant",
        ingredients: {
            butter: 1,
            egg: 1,
            milk: 1,
        },
        durationMs: 45 * 60 * 1000,
        xp: 3,
    },
    {
        emoji: `${Emojis.YuleLog}`,
        id: "yule_log",
        name: "Bûche de Noël",
        ingredients: {
            chocolate: 1,
            milk: 1,
            butter: 1,
        },
        durationMs: 90 * 60 * 1000,
        xp: 7,
    },
    {
        emoji: `${Emojis.ChocoYuleLog}`,
        id: "choco_yule_log",
        name: "Bûche au chocolat",
        ingredients: {
            chocolate: 2,
            milk: 1,
            butter: 1,
        },
        durationMs: 120 * 60 * 1000,
        xp: 11,
        requiresFestiveBook: true,
    },
    {
        emoji: `${Emojis.FoieGras}`,
        id: "foie_gras",
        name: "Foie gras",
        ingredients: {
            duck_liver: 1,
        },
        durationMs: 90 * 60 * 1000,
        xp: 10,
        requiresFestiveBook: true,
    },
    {
        emoji: `${Emojis.Magret}`,
        id: "magret",
        name: "Magret de canard",
        ingredients: {
            duck_liver: 2,
        },
        durationMs: 120 * 60 * 1000,
        xp: 15,
        requiresFestiveBook: true,
    },
    {
        emoji: `${Emojis.DuckConfit}`,
        id: "duck_confit",
        name: "Confit de Canard",
        ingredients: { duck_liver: 3 },
        durationMs: 150 * 60 * 1000,
        xp: 24,
        requiresAncientBook: true,
    },
    {
        emoji: `${Emojis.AncientNougat}`,
        id: "ancient_nougat",
        name: "Ancien Nougat",
        ingredients: { milk: 2, egg: 1, butter: 1 },
        durationMs: 105 * 60 * 1000,
        xp: 14,
        requiresAncientBook: true,
    },
    {
        emoji: `${Emojis.DivineYuleLog}`,
        id: "divine_yule_log",
        name: "Bûche Divine",
        ingredients: { chocolate: 2, milk: 2, butter: 1 },
        durationMs: 180 * 60 * 1000,
        xp: 22,
        requiresAncientBook: true,
    },
    {
        emoji: `${Emojis.SnowyTruffle}`,
        id: "snowy_truffle",
        name: "Truffe Enneigée",
        ingredients: { chocolate: 2, butter: 1 },
        durationMs: 120 * 60 * 1000,
        xp: 16,
        requiresAncientBook: true,
    },
];

const INGREDIENTS: Record<IngredientName, number> = {
    milk: 2,
    egg: 2,
    butter: 3,
    chocolate: 5,
    duck_liver: 8,
};
const ingredientToEmoji: Record<IngredientName, string> = {
    milk: `${Emojis.Milk}`,
    egg: `${Emojis.Egg}`,
    butter: `${Emojis.Butter}`,
    chocolate: `${Emojis.Chocolate}`,
    duck_liver: `${Emojis.DuckLiver}`,
};

function getRecipeCost(recipe: DessertRecipe): number {
    let cost = 0;
    for (const [ing, qty] of Object.entries(recipe.ingredients) as [IngredientName, number][]) {
        const unitCost = INGREDIENTS[ing] ?? 0;
        const quantity = qty ?? 0;
        cost += unitCost * quantity;
    }
    return cost;
}

function xpPerHour(recipe: DessertRecipe): number {
    const hours = recipe.durationMs / (1000 * 60 * 60);
    return +(recipe.xp / hours).toFixed(2);
}

function xpPerSugar(recipe: DessertRecipe): number {
    const cost = getRecipeCost(recipe);
    return cost > 0 ? +(recipe.xp / cost).toFixed(2) : 0;
}
function displayIngredients(recipe: DessertRecipe): string {
    const parts: string[] = [];
    for (const [ing, qty] of Object.entries(recipe.ingredients) as [IngredientName, number][]) {
        const emoji = ingredientToEmoji[ing] ?? '';
        parts.push(`${emoji} x${qty}`);
    }
    return parts.join('/');
}
function displayRecipe(recipe: DessertRecipe): string {
    const r = recipe;
    return `${r.emoji} **${r.name}** - \`${getRecipeCost(r)}\` ${Emojis.Sugar}\nDurée: ${r.durationMs / 60000} min\n XP: ${r.xp} (XP/h: ${xpPerHour(r)}, XP/Sucre: ${xpPerSugar(r)})\n${displayIngredients(r)}`
}
const normalRecipes = DESSERT_RECIPES.filter(r => !r.requiresFestiveBook && !r.requiresAncientBook);
const festiveRecipes = DESSERT_RECIPES.filter(r => r.requiresFestiveBook);
const ancientRecipes = DESSERT_RECIPES.filter(r => r.requiresAncientBook);

function buildSectionSelect(
    active: HelpSectionKey,
    ownerId: string,
    expiresAtMs: number,
    disabled = false
): StringSelectMenuBuilder {
    return new StringSelectMenuBuilder()
        .setCustomId(`help:section:${ownerId}:${expiresAtMs}`)
        .setPlaceholder('Choisir une section')
        .setMinValues(1)
        .setMaxValues(1)
        .setOptions(
            presentationSections.map(s => ({
                label: s.label,
                value: s.value,
                default: s.value === active,
                emoji: s.emoji,
            })),
        )
        .setDisabled(disabled);
}
function getSectionMarkdown(key: HelpSectionKey): string {
    switch (key) {
        case 'base':
            return [
                '### 🍬 Les Sucre d\'Orge',
                `Les ${Emojis.Sugar} **Sucres d\'Orge** sont la monnaie principale de l\'événement. Vous pouvez en obtenir de plusieurs façons :`,
                "- En participant aux discussions dans les salons publics : plus vous participez, plus vous avez de chances d'en recevoir !",
                "-# A partir de 3 participants uniques, un sucre d'orge à 20% de chance d'apparaître à chaque message, contre 5% pour un pack de 3 à 5 sucres d'orge.",
                "- En récupérant des cases du calendrier de l'avent chaque jour.",
                "- En accomplissant des quêtes spéciales et des défis proposés durant l'événement.",
                "",
                "Ils ont de nombreuses utilisations :",
                "- Acheter des ingrédients et des items spéciaux.",
                "- Débloquer des emplacements de four supplémentaires.",


            ].join('\n');
        case 'oven':
            return [
                '## 🔥 Ses fourneaux',
                'Tes fourneaux sont le cœur de ta progression : c\'est là que tu transformes tes ingrédients en **recettes**, en **XP** et en **Points Noël (PN)**.',
                '',
                '### 🧱 Les slots de four',
                '- Tu peux disposer de jusqu\'à **3 emplacements de four** pour cuire plusieurs recettes en simultané.',
                '- Les slots se débloquent progressivement contre des Sucres d\'Orge.',
                '- Tous les fours cuisent à la **même vitesse**, seul le nombre de préparations simultanées change.',
                '',
                '### 🥧 Cuire une recette',
                '- Utilise la commande `/preparer` pour lancer une cuisson.',
                '- Le bot te propose automatiquement les recettes que tu peux faire en fonction des **ingrédients que tu possèdes**.',
                '- Tu sélectionnes un plat/dessert, il occupe un slot de four pendant un certain temps.',
                '',
                '### 🎁 XP ou PN ?',
                '- Une fois la cuisson terminée, tu peux :',
                '  - **Consommer** le dessert pour gagner de l\'XP de chef.',
                '  - **Donner** pour transformer son XP en **Points Noël (PN)** et contribuer à la **Cagnotte Commune**.',
                '',
                '-# C\'est à toi de choisir si tu veux privilégier ton **niveau de Maître Cuisinier** ou la **récompense collective du calendrier de l\'avent**.',
                '',
                '_Pense à récupérer régulièrement tes cuissons : un four qui dort, c\'est du temps perdu._',
            ].join('\n');
        case 'recipes':
            return [
                `## 📜 Les Recettes`,
                "- Les **Recettes** sont les plans que vous utilisez pour créer des desserts ou des plats dans vos fours.",
                "- Chaque recette nécessite des **Ingrédients** spécifiques que vous devez collecter, soit par l'achat dans le marché de Noël, soit par l'obtention dans le calendrier de l'avent ou encore par un drop admin spécial.",
                "- Plus la recette est complexe, ou comporte des ingrédients rares, plus elle rapporte d'XP et de PN une fois cuite.",
                "### Recettes de base",
                `${normalRecipes.map(r => displayRecipe(r)).join('\n\n')}`,
                "### Recettes avec Livre de Recettes Festives",
                `${festiveRecipes.map(r => displayRecipe(r)).join('\n\n')}`,
                "### Recettes avec Ancien Livre de Recettes",
                `${ancientRecipes.map(r => displayRecipe(r)).join('\n\n')}`
            ].join('\n');
        case 'house':
            return [
                '### 🏠 Sa Maison',
                "Votre maison est votre petit coin personnel dans l'événement. Elle regroupe vos informations principales comme :",
                "- Votre niveau actuel et votre progression en XP.",
                "- Le nombre de Sucres d'Orge et de PN que vous possédez.",
                "- Un résumé intelligent de vos fours et de vos activités récentes.",
                "-# Ce résumé est conçu pour suivre l'activité en temps réel de vos fours, vous donnant ainsi l'information la plus pertinente au bon moment, par exemple si un four est prêt à être récolté etc.",
                "",
                "- C'est là que vous gérez vos fours, stockez vos ingrédients et suivez votre progression.",
                "- Améliorer votre maison débloque de nouvelles fonctionnalités, des emplacements de stockage supplémentaires et des bonus de production.",
            ].join('\n');
        case 'calendar':
            return [
                '## 🎅 Calendrier & Contributions',
                '### 📅 Le Calendrier de l\'Avent',
                '- Chaque jour de décembre jusqu\'au 25, une nouvelle case du calendrier de l\'avent s\'ouvre.',
                '- Chaque case contient des récompenses variées :',
                `${fields.map(f => `- ${f.name}\n${f.value}`).join('\n')}`,
                '### 🎁 La Cagnotte Commune',
                'Pour débloquer les cases du calendrier, toute la communauté doit contribuer en **Points Noël (PN)** dans <#1444813168697151568>.',
                '- Chaque recette cuite peut être **donnée** pour convertir son XP en PN et contribuer à la cagnotte à l\'aide de la commande `/atelier`.',
                '- Si la communauté atteint les objectifs de contribution chaque jour, la case du calendrier du jour suivant sera débloquée. Mais attention : si les objectifs ne sont pas atteints, la case restera verrouillée !',
                '-# Seuls les participants ayant contribué pourront accéder aux récompenses du calendrier. A savoir que le premier du classement voit ses récompenses doublées !',
                '',
                '_Travaillez ensemble pour maximiser vos contributions et débloquer toutes les surprises du calendrier !_',
            ].join('\n');
        case 'special_items':
    return [
        '## 🎁 Ses Items Spéciaux',
        'Les **items spéciaux** sont des objets uniques qui améliorent fortement ta capacité de production. Ils sont pensés pour :',
        '- **accélérer** tes cuissons,',
        '- **augmenter** tes gains,',
        '- te donner un **avantage compétitif** sur les autres chefs.',
        '### 🔥 Exemples d\'items spéciaux',
        `- ${Emojis.Mitt || '🧤'} **Gant de cuisine enchanté** : Permet d'avoir **15%** de chance de doubler la production d'une recette (permanent).`,
        `- ${Emojis.FrozenHourglass || '⏳'} **Sablier Givré** : Raccourcit le temps de cuisson de toutes tes recettes de **30%** (permanent).`,
        `- ${Emojis.FestiveBook || '📕'} **Livre de Recettes Festives** : débloque des recettes festives plus rentables que les recettes de base.`,
        `- ${Emojis.AncientBook || '📘'} **Ancien Livre de Recettes** : débloque les **recettes oubliées**, les plus rentables de l'événement.`,
        `- ${Emojis.GardenGnome || '🧙‍♂️'} **Nain de jardin** : Raccourcit le temps de cuisson de toutes tes recettes de **10%** (permanent).`,
        `- ${Emojis.MagicSpatula || '🍴'} **Spatule Magique** : Permet de récupérer automatiquement les recettes terminées (permanent).`,
        `- ${Emojis.MalevolentMitt || '🧤'} **Gant de cuisine maléfique** : Permet de doubler les chances d'un chapardage (36h).`,
        `- ${Emojis.FrozenShield || '🛡️'} **Bouclier Givré** : Permet de se protéger contre les chapardages de sucreries (12h).`,
        '',
        'Certains de ces items sont :',
        '- obtenables dans le **shop** contre des Sucres d\'Orge,',
        '- débloqués via des **paliers de calendrier de l\'avent**,',
        '- ou gagnés en **récompense de classement**.',
        '',
        '_Bien choisir quand et quoi acheter fait toute la différence entre un simple cuistot… et un véritable Maître Cuisinier._',
    ].join('\n');
        case 'levels':
    return [
        '## ⭐ Ses Niveaux (Maître Cuisinier)',
        'Ton **niveau de Maître Cuisinier** représente ta progression personnelle pendant l\'événement.',
        '',
        '### 🔼 Comment gagner de l\'XP ?',
        '- En cuisinant des recettes dans ton four.',
        '- En consommant tes desserts au lieu de les offrir au Père Noël.',
        '- En profitant d\'objets et de recettes plus rentables pour optimiser ton **XP/h**.',
        '',
        'Chaque recette indique clairement :',
        '- son **XP totale**,',
        '- son **XP/h**,',
        '- son **XP par Sucre d\'Orge investi**.',
        '',
        '### 🏆 Le classement des Maîtres Cuisiniers',
        '- Tout au long de l\'événement, un classement des **chefs les plus avancés** est tenu à jour.',
        '- Le **25 décembre**, le joueur ayant atteint le **plus haut niveau de Maître Cuisinier** remportera le **Cadeau Ultime du Père Noël**.',
        '',
        '### 🎁 Niveaux globaux & Sucres d\'Orge passifs',
        '- Ton niveau te permet aussi de recevoir des Sucres d\'Orge **passivement** chaque jour.',
        '- Plus tu es haut niveau, plus tu seras récompensé chaque jour durant l\'événement.',
        '',
        'Formule Sucres d\'Orge passifs quotidiens :',
        "```",
        "gains = 1 + level * 2",
        "```",
        '',
        'Formule XP nécessaire pour monter de niveau :',
        "```",
        "xp_needed = 5 * (level^2) + 50 * level + 100",
        "```",
        '',
        '_Ton objectif : utiliser intelligemment tes fours, tes recettes et tes items pour être prêt à tout donner avant le 25._',
    ].join('\n');
        default:
    return 'Pas encore disponible.';
}
}

async function renderHelpMenu(
    userId: string,
    active: HelpSectionKey = 'base',
    expiresAtMs?: number,
    disabled = false
): Promise<BiscottiBuilder> {
    const expiry = expiresAtMs ?? (Date.now() + 15 * 60 * 1000);
    const select = buildSectionSelect(active, userId, expiry, disabled);

    const container = new BiscottiBuilder()
        .addTextDisplayComponents(td =>
            td.setContent(`## Présentation - ${presentationSections.find(s => s.value === active)?.label ?? ''}`),
        )
        .addSeparatorComponents(sep => sep.setSpacing(SeparatorSpacingSize.Small).setDivider(true))
        .addTextDisplayComponents(td => td.setContent(getSectionMarkdown(active)))
        .addSeparatorComponents(sep => sep.setSpacing(SeparatorSpacingSize.Small).setDivider(true))
        .addActionRowComponents(row => row.setComponents(select));

    return container;
}
export async function onHelpSelect(i: StringSelectMenuInteraction) {
    if (!i.customId.startsWith('help:section')) return;

    const parts = i.customId.split(':');
    const ownerId = parts[2];
    const expiresAtMs = Number(parts[3] ?? 0);
    const now = Date.now();
    const expired = now > expiresAtMs;

    if (i.user.id !== ownerId) {
        return i.reply({ content: '⛔ Ce menu ne vous appartient pas.', ephemeral: true });
    }

    if (expired) {
        const container = await renderHelpMenu(ownerId, 'base', expiresAtMs, true);
        return i.update({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
        });
    }

    const active = (i.values?.[0] ?? 'base') as HelpSectionKey;
    const container = await renderHelpMenu(ownerId, active, expiresAtMs, false);
    await i.update({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
    });
}

export default CommandBuilder({
    name: "presentation",
    description: "Affiche la présentation de l'événement de Noël.",
    cooldown: 10,
    permissions: [PermissionFlagsBits.SendMessages]
}, async (interaction, app) => {
    const expiresAt = Date.now() + 15 * 60 * 1000;
    const container = await renderHelpMenu(interaction.user.id, 'base', expiresAt);
    await interaction.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
})