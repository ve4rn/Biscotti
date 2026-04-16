# Biscotti

Biscotti is an old December 2025 Discord event bot built around a Christmas cooking game. Players create their house, collect candy canes, buy ingredients, prepare recipes in ovens, transform finished dishes into XP or community points, and unlock Advent calendar rewards through server-wide participation.

The project is written in TypeScript with Discord.js and Prisma.

## Features

- Player profiles with a house, XP, candy canes, inventory items, contributions, and oven slots.
- A cooking loop where players buy ingredients, prepare recipes, wait for ovens, and claim finished dishes.
- A daily shop that refreshes every day with weighted random items.
- Community contribution goals for unlocking Advent calendar doors.
- Advent calendar rewards based on the previous day's contribution ranking.
- Random candy cane drops in active chat channels.
- Leaderboards for XP and Points Noel.
- Stealing mechanics with defensive and offensive temporary items.
- Discord Components V2 panels for menus, buttons, inventories, shops, and dashboards.

## Requirements

- Node.js 18 or newer.
- A PostgreSQL database.
- A Discord application and bot token.
- A Discord guild for private event commands.

## Setup

Install dependencies:

```bash
npm install
```

Create a `.env` file:

```env
TOKEN=your_discord_bot_token
CLIENT_ID=your_discord_application_id
GUILD_ID=your_discord_guild_id
DATABASE_URL=postgresql://user:password@host:port/database
```

Generate the Prisma client:

```bash
npx prisma generate
```

Apply database migrations:

```bash
npx prisma migrate deploy
```

Build and start the bot:

```bash
npm run build
npm run start
```

## Scripts

| Script | Description |
| --- | --- |
| `npm run check` | Type-checks the TypeScript source without emitting files. |
| `npm run build` | Compiles TypeScript from `build/` into the runtime `src/` directory. |
| `npm run start` | Starts the compiled bot through `index.js`. |

## Commands

### `/presentation`

Displays the event guide. It explains the house, ovens, Advent calendar, recipes, levels, special items, candy canes, and community contribution system.

### `/maison`

Creates or displays the player's house.

The house panel shows:

- XP level and progress.
- Unlocked oven slots.
- Current candy cane balance.
- Daily and total Points Noel contributions.
- Active anti-steal shield status, when available.

If the house is still under construction, the player can spend candy canes to finish it faster.

### `/cuisine`

Displays the player's inventory, grouped into:

- Ingredients.
- Prepared recipes.
- Special items.

Empty or expired items are cleaned before the inventory is shown.

### `/preparer`

Starts cooking a recipe in the first available unlocked oven.

Arguments:

| Argument | Type | Description |
| --- | --- | --- |
| `recette` | Autocomplete string | The recipe to prepare. Autocomplete shows available and missing recipes based on inventory. |

Recipes require ingredients and may require special recipe books. Some special items reduce cooking time.

### `/fourneaux`

Displays the player's ovens.

Players can:

- See each oven state.
- Pay candy canes to skip remaining cooking time.
- Claim finished recipes.
- Unlock additional oven slots.

The Magic Spatula can automatically claim ready recipes.

### `/atelier`

Opens the workshop for prepared recipes.

Players can select finished dishes and either:

- Consume them for XP.
- Donate them as Points Noel.

Donating updates the contribution panel.

### `/classement`

Displays leaderboards.

Available leaderboard views:

- Global XP ranking.
- Daily Points Noel ranking.

The leaderboard uses a short cache to avoid excessive database reads.

### `/chapardage`

Attempts to steal candy canes from another player.

Arguments:

| Argument | Type | Description |
| --- | --- | --- |
| `cible` | User | The player to target. |
| `plage` | Autocomplete string | The number range used for the steal attempt. |

The steal amount depends on the difference between the thief's and target's candy cane balances. The Malevolent Mitt increases the target range size, while the Frozen Shield can block stealing attempts.

### `/bouclier`

Activates a Frozen Shield from the player's inventory.

The shield protects the player's house against candy cane stealing for 12 hours.

## Passive Systems

### Daily Shop

The daily shop posts a panel in its configured channel. Items are picked from a weighted catalog and can include:

- Ingredients.
- Recipe books.
- Oven and cooking helpers.
- Steal-related items.
- Defensive items.

Stock and per-player limits are enforced through the database.

### Advent Calendar

The Advent calendar posts a panel with doors for the event period.

Players can claim the current door when the rules allow it. Rewards include:

- Candy canes.
- XP.
- Ingredients.

Some doors depend on community contribution goals from the previous day.

### Community Contributions

The contribution panel tracks daily Points Noel progress against a generated target. Players contribute by donating prepared recipes through `/atelier`.

### Candy Cane Drops

When chat is active enough, Biscotti can spawn clickable candy cane drops. Players with a profile can claim the drop and add it to their balance.

## Special Items

| Item | Effect |
| --- | --- |
| Festive Recipe Book | Unlocks festive recipes. |
| Ancient Recipe Book | Unlocks ancient recipes. |
| Frozen Hourglass | Reduces cooking time by 30%. |
| Garden Gnome | Reduces cooking time by 10%. |
| Magic Spatula | Automatically claims ready recipes. |
| Enchanted Mitt | Gives a chance to double claimed recipe output. |
| Malevolent Mitt | Improves stealing odds for 36 hours. |
| Frozen Shield | Protects against stealing for 12 hours. |

## Project Structure

```text
build/          TypeScript source files
src/            Compiled runtime files generated by npm run build
prisma/         Prisma schema and migrations
index.js        Runtime entry point
```

## Notes

- `build/` is the source directory.
- `src/` is generated output and is used by `index.js`.
- Public commands are registered globally.
- Private event commands are registered to the configured guild.
- Channel and message IDs are currently configured in code constants.

## License

AGPL-3.0-only
