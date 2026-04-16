import App from "./App";
import { pathToFileURL } from 'url';
import fs, { readdirSync } from 'fs';
import { 
    RESTPostAPIChatInputApplicationCommandsJSONBody, 
    REST, 
    Routes, 
    ApplicationCommand, 
    MessageFlags, 
    ActivityType,
    ChatInputCommandInteraction
} from 'discord.js'
import ConsoleMessage from "./ConsoleMessage.js";
import { Command, Event } from "./main.js";
import path from 'path';
import { buildCommand, Emojis, cleanText } from '../utils/main.js'
import dotenv from 'dotenv';
import { shopInterval } from "../utils/shop.js";
import { contributionInterval } from "../utils/contribution.js";
import { aventInterval } from "../utils/avent.js";
dotenv.config();
type Cooldown = {
    endAt: number;
    timer: NodeJS.Timeout | null;
};

const EVENT_CHANNELS = {
    shop: "1444813092864135430",
    contribution: "1444813168697151568",
    avent: "1444813133070729360",
} as const;

const PRESENCE_ROTATION_MS = 10 * 60 * 1000;

const COMMAND_ERROR_REPLIES = [
    `Oups… une miette s'est glissée dans mes circuits. Donne-moi une seconde, je souffle dessus ! ${Emojis.Snowflake}${Emojis.Cookie}`,
    `Je voulais faire un truc magique… et j’ai juste fait un bug. Tiens un cookie pour me pardonner ${Emojis.Cookie}`,
    `Minute ! J’ai renversé un peu de lait sur ma commande… j’essuie et je reviens ! ${Emojis.Milk}`,
    `Je crois que j’ai mélangé ta demande avec la recette de ma bûche… je corrige ça... ${Emojis.YuleLog}`,
    `Oh non ! Mon four est en panne, je ne peux pas exécuter ta commande pour l’instant ! ${Emojis.Mitt}${Emojis.FrozenHourglass}`
];

export default class AppManager {
    clientId: string;
    guildId: string;
    app: App;
    token: string;
    publicSlashCommands: RESTPostAPIChatInputApplicationCommandsJSONBody[];
    privateSlashCommands: RESTPostAPIChatInputApplicationCommandsJSONBody[];
    cachePublicCommands: ApplicationCommand[];
    cooldown: Map<string, Cooldown>;
    constructor(clientId: string, guildId: string, app: App) {
        this.clientId = clientId;
        this.guildId = guildId;
        this.app = app;
        this.token = process.env.TOKEN as string;
        this.publicSlashCommands = [], this.privateSlashCommands = [], this.cooldown = new Map<string, Cooldown>(), this.cachePublicCommands = [];
        this.verifyEnvironment();
        this.app.login(this.token);
        this.app.on('clientReady', async (client) => {

            const guild = await client.guilds.fetch(this.guildId);
            let i = 0;
            setInterval(async () => {
                const parts = [
                    "Plus tu cuisines avec le cœur",
                    "plus le Père Noël sera fier !",
                ]
                client.user.setPresence({ activities: [{ name: parts[i % parts.length], type: ActivityType.Playing }], status: 'dnd' });
                i++;
            }, PRESENCE_ROTATION_MS);
            await this.init();
            await this.registerCommands();
            await this.deployPrivateCommands();

            if (!guild) {
                new ConsoleMessage('Error', `Guild with ID ${this.guildId} not found.`);
                return;
            }
            await shopInterval(client, EVENT_CHANNELS.shop);
            await contributionInterval(client, EVENT_CHANNELS.contribution);
            await aventInterval(client, EVENT_CHANNELS.avent);
            guild.commands.set(this.privateSlashCommands)
        })

        this.app.on('interactionCreate', async (interaction) => {
            if (interaction.isAutocomplete()) {
                const command = this.app.commands.get(interaction.commandName);
                if (command?.autocomplete) {
                    try {
                        await command.autocomplete(interaction, this.app);
                    } catch (error) {
                        new ConsoleMessage('Error', `Autocomplete error for '${command.options.name}': ${error}`);
                    }
                }
                return;
            }

            if (!interaction.isChatInputCommand()) return;

            const command = this.app.commands.get(interaction.commandName);
            if (!command) return;

            const cooldownSec = Math.max(0, command.options.cooldown ?? 5);
            const cooldownMs = cooldownSec * 1000;

            if (cooldownMs === 0) {
                try {
                    await command.execute(interaction, this.app);
                } catch (error) {
                    await this.replyWithCommandError(interaction, command, error);
                }
                return;
            }

            const cooldownCode = `${interaction.user.id}:${command.options.name}`;
            const now = Date.now();

            const entry = this.cooldown.get(cooldownCode);
            if (entry && entry.endAt > now) {
                const timeRemaining = Math.max(0, Math.ceil((entry.endAt - now) / 1000));
                return interaction.reply({
                    content: `Oh oh ! Evite de trop chauffer le four ! Merci d'attendre encore **${timeRemaining > 1 ? timeRemaining + ' secondes' : timeRemaining + ' seconde'}** avant de réutiliser la commande \`${command.options.name}\`. ${Emojis.FrozenHourglass}`,
                    flags: MessageFlags.Ephemeral
                });
            }

            if (entry?.timer) {
                try { clearTimeout(entry.timer); } catch { }
            }
            const endAt = now + cooldownMs;
            const timer = setTimeout(() => {
                this.cooldown.delete(cooldownCode);
            }, cooldownMs);
            timer.unref?.();

            this.cooldown.set(cooldownCode, { endAt, timer });
            try {
                await command.execute(interaction, this.app);
            } catch (error) {
                await this.replyWithCommandError(interaction, command, error);
            }
        });

    }
    private async replyWithCommandError(
        interaction: ChatInputCommandInteraction,
        command: Command,
        error: unknown
    ): Promise<void> {
        new ConsoleMessage(
            'Error',
            `Une erreur est survenue avec la commande '${command.options.name}': ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
        );

        const text = cleanText(COMMAND_ERROR_REPLIES[Math.floor(Math.random() * COMMAND_ERROR_REPLIES.length)]);

        try {
            if (interaction.deferred || interaction.replied) await interaction.editReply(text);
            else await interaction.reply({
                content: text,
                flags: MessageFlags.Ephemeral
            });
        } catch {
            try {
                await interaction.followUp({
                    content: text,
                    flags: MessageFlags.Ephemeral
                });
            } catch { }
        }
    }

    private async init(): Promise<void> {
        await this.loadCommands();
        await this.loadEvents();
    }
    private async loadCommands(): Promise<void> {
        const commandsFolder = ["public", "private"];

        for (const folder of commandsFolder) {
            const commandPath = path.resolve(process.cwd(), `./src/commands/${folder}`);
            const directories = readdirSync(commandPath);

            for (const dir of directories) {
                const commandDirPath = path.resolve(commandPath, dir);
                const commandFiles = readdirSync(commandDirPath).filter((file) => file.endsWith(".ts") || file.endsWith(".js"));

                for (const file of commandFiles) {
                    try {
                        const fileCommand = await import(pathToFileURL(path.resolve(commandDirPath, file)).href);
                        const command = fileCommand.default as Command;
                        if (!command?.options.name) {
                            new ConsoleMessage('Warn', `Command '${file}' is missing a name.`);
                            continue;
                        }

                        this.app.commands.set(command.options.name, command);
                        const { type, ...cleanOptions } = command.options;
                        const cmd = await buildCommand(cleanOptions);

                        if (folder === "public") {
                            this.publicSlashCommands.push(cmd);
                        } else this.privateSlashCommands.push(cmd);
                    } catch (error) {
                        new ConsoleMessage('Error', `An error occurred while loading command '${file}': ${error}`);
                    }
                }
            }
        }
    }
    public async loadEvents(): Promise<void> {
        const eventPath = path.resolve(process.cwd(), './src/events');
        const folders = readdirSync(eventPath);
        for (const folder of folders) {
            const folderPath = path.join(eventPath, folder);
            const files = fs.readdirSync(folderPath).filter(file => file.endsWith('.ts') || file.endsWith('.js'));

            for (const file of files) {
                const filePath = path.join(folderPath, file);
                const fileURL = pathToFileURL(filePath).href;
                try {
                    const eventModule = await import(fileURL);
                    const event = eventModule.default as Event<'messageCreate'>;
                    if (!event?.options?.name) {
                        console.warn(`Event '${file}' is missing a name.`);
                        continue;
                    }
                    this.app.on(event.options.name, (...args) => event.execute(...args));
                } catch (error) {
                    console.error(`Failed to load event at ${filePath}:`, error);
                }
            }
        }
    }
    private async verifyEnvironment(): Promise<void> {
        const token = process.env.TOKEN;
        if (!token) {
            new ConsoleMessage('Error', "'TOKEN' environment variable is missing.");
            return;
        }
        if (!await this.isValidToken(token)) {
            new ConsoleMessage('Error', "'TOKEN' environment variable is invalid.");
            return;
        }
        this.token = token;
        if (!this.clientId) {
            new ConsoleMessage('Error', "Client ID is missing.");
            return;
        }
        if (!this.guildId) {
            new ConsoleMessage('Error', "Guild ID is missing.");
            return;
        }
        if (!await this.isValidClient(this.clientId)) {
            new ConsoleMessage('Error', "Invalid client ID.");
            return;
        }
        if (!await this.isValidGuild(this.guildId)) {
            new ConsoleMessage('Error', "Invalid guild ID.");
        }
    }
    private async isValidToken(token: string): Promise<boolean> {
        try {
            const response = await fetch('https://discord.com/api/v10/users/@me', {
                headers: {
                    Authorization: `Bot ${token}`,
                },
            });
            return response.ok;
        } catch (error) {
            return false;
        }
    }
    private async isValidClient(id: string): Promise<boolean> {
        try {
            const response = await fetch(`https://discord.com/api/v10/oauth2/applications/${id}/rpc`);
            return response.ok;
        } catch (error) {
            return false;
        }
    }
    private async isValidGuild(id: string): Promise<boolean> {
        try {
            const response = await fetch(`https://discord.com/api/v10/guilds/${id}`, {
                headers: {
                    Authorization: `Bot ${this.token}`,
                },
            });
            return response.ok;
        } catch (error) {
            return false;
        }
    }
    private async registerCommands(): Promise<void> {
        const rest = new REST({ version: '10' }).setToken(this.token as string);
        try {
            new ConsoleMessage('Info', 'Registering public commands...');
            await rest.put(Routes.applicationCommands(this.clientId), {
                body: this.publicSlashCommands,
            });
            new ConsoleMessage('Success', 'Public commands successfully registered.');

        } catch (error) {
            new ConsoleMessage('Error', `An error occurred while registering commands: ${error}`);
        }
    }
    private async deployPrivateCommands(): Promise<void> {
        const rest = new REST({ version: '10' }).setToken(this.token as string);
        try {
            new ConsoleMessage('Info', 'Deploying private commands...');
            await rest.put(Routes.applicationGuildCommands(this.clientId, this.guildId), {
                body: this.privateSlashCommands,
            });
            new ConsoleMessage('Success', 'Private commands successfully deployed.');
        } catch (error) {
            new ConsoleMessage('Error', `An error occurred while deploying private commands: ${error}`);
        }
    }
}    
