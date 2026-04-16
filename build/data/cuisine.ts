export type DessertId =
    | "cookie"
    | "yule_log"
    | "choco_yule_log"
    | "foie_gras"
    | "magret"
    | "duck_confit"
    | "ancient_nougat"
    | "divine_yule_log"
    | "snowy_truffle";

export type IngredientName = "egg" | "chocolate" | "milk" | "butter" | "duck_liver";

export type SpecialItemName =
    | "magic_spatula"
    | "ancient_recipe_book"
    | "frozen_hourglass"
    | "festive_recipe_book"
    | "mitt"
    | "garden_gnome"
    | "malevolent_mitt"
    | "frozen_shield";

export type CuisineItemName = DessertId | IngredientName | SpecialItemName;

export type DessertRecipe = {
    id: DessertId;
    name: string;
    ingredients: Partial<Record<IngredientName, number>>;
    durationMs: number;
    xp: number;
    requiresFestiveBook?: boolean;
    requiresAncientBook?: boolean;
};

export type InventoryMap = Record<string, number>;

type InventoryItem = {
    name: string;
    quantity: number;
};

export const DESSERT_RECIPES: DessertRecipe[] = [
    {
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
        id: "duck_confit",
        name: "Confit de canard",
        ingredients: { duck_liver: 3 },
        durationMs: 150 * 60 * 1000,
        xp: 24,
        requiresAncientBook: true,
    },
    {
        id: "ancient_nougat",
        name: "Ancien nougat",
        ingredients: { milk: 2, egg: 1, butter: 1 },
        durationMs: 105 * 60 * 1000,
        xp: 14,
        requiresAncientBook: true,
    },
    {
        id: "divine_yule_log",
        name: "Bûche Divine",
        ingredients: { chocolate: 2, milk: 2, butter: 1 },
        durationMs: 180 * 60 * 1000,
        xp: 22,
        requiresAncientBook: true,
    },
    {
        id: "snowy_truffle",
        name: "Truffe enneigée",
        ingredients: { chocolate: 2, butter: 1 },
        durationMs: 120 * 60 * 1000,
        xp: 16,
        requiresAncientBook: true,
    },
];

export const DESSERT_ITEM_NAMES = DESSERT_RECIPES.map((recipe) => recipe.id);

export const INGREDIENT_ITEM_NAMES: IngredientName[] = [
    "egg",
    "chocolate",
    "milk",
    "butter",
    "duck_liver",
];

export const SPECIAL_ITEM_NAMES: SpecialItemName[] = [
    "magic_spatula",
    "ancient_recipe_book",
    "frozen_hourglass",
    "festive_recipe_book",
    "mitt",
    "garden_gnome",
    "malevolent_mitt",
    "frozen_shield",
];

export const PREPARATION_ITEM_NAMES = [
    "egg",
    "chocolate",
    "milk",
    "butter",
    "duck_liver",
    "festive_recipe_book",
    "frozen_hourglass",
    "ancient_recipe_book",
    "garden_gnome",
] as const;

export const INGREDIENT_PRICES: Record<IngredientName, number> = {
    milk: 2,
    egg: 2,
    butter: 3,
    chocolate: 5,
    duck_liver: 8,
};

export const INGREDIENT_DISPLAY_NAMES: Record<IngredientName, string> = {
    egg: "Œuf",
    chocolate: "Chocolat",
    milk: "Lait",
    butter: "Beurre",
    duck_liver: "Foie de canard",
};

export const CUISINE_ITEM_DISPLAY_NAMES: Record<CuisineItemName, string> = {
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
    frozen_shield: "Bouclier Givré",
    malevolent_mitt: "Gant de cuisine maléfique",
    cookie: "Cookie fondant",
    yule_log: "Bûche de Noël",
    choco_yule_log: "Bûche au chocolat",
    foie_gras: "Foie gras",
    magret: "Magret de canard",
    duck_confit: "Confit de canard",
    ancient_nougat: "Nougat des anciens",
    divine_yule_log: "Bûche divine",
    snowy_truffle: "Truffe enneigée",
};

export function getCuisineItemDisplayName(itemName: CuisineItemName): string {
    return CUISINE_ITEM_DISPLAY_NAMES[itemName];
}

export function buildInventoryMap(items: InventoryItem[]): InventoryMap {
    const inv: InventoryMap = {};
    for (const it of items) {
        inv[it.name] = (inv[it.name] || 0) + it.quantity;
    }
    return inv;
}

export function hasInventoryItem(inv: InventoryMap, itemName: string): boolean {
    return (inv[itemName] || 0) > 0;
}

export function hasFestiveBook(inv: InventoryMap): boolean {
    return hasInventoryItem(inv, "festive_recipe_book");
}

export function hasAncientBook(inv: InventoryMap): boolean {
    return hasInventoryItem(inv, "ancient_recipe_book");
}

export function hasFrozenHourglass(inv: InventoryMap): boolean {
    return hasInventoryItem(inv, "frozen_hourglass");
}

export function hasGardenGnome(inv: InventoryMap): boolean {
    return hasInventoryItem(inv, "garden_gnome");
}

export function canMakeRecipe(
    recipe: DessertRecipe,
    inv: InventoryMap
): boolean {
    if (recipe.requiresFestiveBook && !hasFestiveBook(inv)) {
        return false;
    }
    if (recipe.requiresAncientBook && !hasAncientBook(inv)) {
        return false;
    }

    for (const [ingName, needed] of Object.entries(recipe.ingredients)) {
        const have = inv[ingName] || 0;
        if (have < (needed ?? 0)) return false;
    }

    return true;
}

export function getMissingForRecipe(recipe: DessertRecipe, inv: InventoryMap): string[] {
    const missing: string[] = [];

    if (recipe.requiresFestiveBook && !hasFestiveBook(inv)) {
        missing.push("Livre de Recettes Festives");
    }
    if (recipe.requiresAncientBook && !hasAncientBook(inv)) {
        missing.push("Ancien Livre de Recettes");
    }

    for (const [ingName, needed] of Object.entries(recipe.ingredients)) {
        const ingredientName = ingName as IngredientName;
        const have = inv[ingredientName] || 0;
        const diff = (needed ?? 0) - have;
        if (diff > 0) {
            missing.push(`${diff}x ${INGREDIENT_DISPLAY_NAMES[ingredientName]}`);
        }
    }

    return missing;
}

export function getRecipeCost(recipe: DessertRecipe): number {
    let cost = 0;
    for (const [ing, qty] of Object.entries(recipe.ingredients) as [IngredientName, number][]) {
        cost += (INGREDIENT_PRICES[ing] ?? 0) * (qty ?? 0);
    }
    return cost;
}
