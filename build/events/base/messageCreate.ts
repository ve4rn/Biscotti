import { EventBuilder } from "../../config/EventBuilder.js";
import { ButtonInteraction, ButtonStyle, Message, MessageFlags, SeparatorSpacingSize } from "discord.js";
import { generateUUID, Emojis } from '../../utils/main.js';
import crypto from "node:crypto";
import { BiscottiBuilder } from "../../config/BiscottiBuilder.js";
import { prisma } from "../../config/Prisma.js";
import { updateHouseSugar } from '../../commands/private/event/maison.js';
import { isUserInDb } from '../../utils/main.js';

const REQUIRE_MIN_PARTICIPANTS = true;
const MIN_PARTICIPANTS = 3;

const channelParticipants = new Map<string, Set<string>>();
const channelCooldown = new Map<string, boolean>();
type SugarDrop =
    | { kind: "single"; amount: number }
    | { kind: "pack"; amount: number };

const drops = new Map<string, SugarDrop>();
function trackParticipant(message: Message) {
    if (!message.inGuild()) return;

    const channelId = message.channelId;
    const userId = message.author.id;

    let set = channelParticipants.get(channelId);
    if (!set) {
        set = new Set<string>();
        channelParticipants.set(channelId, set);
    }
    set.add(userId);
}

function hasEnoughParticipants(message: Message): boolean {
    if (!message.inGuild()) return false;
    const set = channelParticipants.get(message.channelId);
    const count = set?.size ?? 0;
    return count >= MIN_PARTICIPANTS;
}

function rollSugarDrop(): SugarDrop | null {

    const roll = crypto.randomInt(0, 100);

    if (roll < 5) {
        const amount = crypto.randomInt(3, 6);
        return { kind: "pack", amount };
    }
    if (roll < 25) {
        return { kind: "single", amount: 1 };
    }
    return null;
}

function generateSugarDropPanel(
    winnerId: string | null,
    drop: SugarDrop,
    dropId: string
): BiscottiBuilder {
    const panel = new BiscottiBuilder()
        .addTextDisplayComponents(td => td.setContent(`### Drop de sucre d'orge ! ${Emojis.Sugar}`))
        .addSeparatorComponents(sep => sep.setSpacing(SeparatorSpacingSize.Small).setDivider(false))
    if (winnerId) {
        panel.addSectionComponents(section =>
            section.addTextDisplayComponents(td =>
                td.setContent(
                    `<@${winnerId}> a ramassé ${drop.kind === "pack" ? `un pack de \`${drop.amount}\` ${Emojis.Sugar}` : `\`${drop.amount}\` ${Emojis.Sugar}`}`))
                .setButtonAccessory(btn =>
                    btn.setCustomId(`drop:${dropId}`)
                        .setLabel("Ramasser")
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(true)
                )
        )
    } else {
        panel.addSectionComponents(section =>
            section.addTextDisplayComponents(td =>
                td.setContent(
                    drop.kind === "pack" ? "Un pack de " + drop.amount + " sucres d'orge est tombé !" : "Un sucre d'orge est tombé !"))
                .setButtonAccessory(btn =>
                    btn.setCustomId(`drop:${dropId}`)
                        .setLabel("Ramasser")
                        .setStyle(ButtonStyle.Secondary)
                )
        )
    }

    return panel;
};

async function spawnSugarDropPanel(message: Message, drop: SugarDrop) {
    const dropId = generateUUID();
    drops.set(dropId, drop);
    channelCooldown.set(message.channelId, true);
    setTimeout(() => {
        channelCooldown.delete(message.channelId);
    }, 1 * 90 * 1000);
    const panel = generateSugarDropPanel(
        null,
        drop,
        dropId
    )
    if (message.channel && message.channel.type === 0) {
        await message.channel.send({
            components: [panel],
            flags: MessageFlags.IsComponentsV2
        });
    }
    
    channelParticipants.delete(message.channelId);
}
export async function claimSugarDrop(interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith('drop:')) return;
    if (!await isUserInDb(interaction.user.id)) {
        return interaction.reply({
            content: `*Des petits lutins te barrent la route...*\nOn dirait que tu n'as pas encore de profil... Et si tu en créais un avec la commande \`/maison\` ? ${Emojis.Snowflake}`,
            flags: MessageFlags.Ephemeral
        });
    }
    const dropId = interaction.customId.split(':')[1];
    const userId = interaction.user.id;

    const drop = drops.get(dropId);
    if (!drop) {
        return interaction.reply({
            content: `On dirait bien que ce drop a déjà été ramassé...`,
            flags: MessageFlags.Ephemeral
        });
    }
    drops.delete(dropId);
    await prisma.sugar.upsert({
        where: { userId },
        create: {
            userId,
            amount: drop.amount,
        },
        update: {
            amount: { increment: drop.amount },
        },
    });

    const panel = generateSugarDropPanel(
        userId,
        drop,
        dropId
    );

    await interaction.update({
        components: [panel],
    });
    updateHouseSugar(userId, drop.amount);
}
export default EventBuilder(
    {
        name: "messageCreate",
        description: "Gère les messages de Biscotti (drops de Sucres d'Orge).",
    },
    async (message: Message) => {
        if (message.author.bot || message.webhookId) return;
        if (!message.inGuild()) return;
        if (message.author.id === message.client.user?.id) return;
        if (channelCooldown.get(message.channelId)) {
            return;
        }
        trackParticipant(message);

        if (REQUIRE_MIN_PARTICIPANTS && !hasEnoughParticipants(message)) {
            return;
        }
        const drop = rollSugarDrop();
        if (!drop) return;
        
        await spawnSugarDropPanel(message, drop);
    }
);
