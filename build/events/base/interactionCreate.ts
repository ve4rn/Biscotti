import { EventBuilder } from "../../config/EventBuilder.js";
import { onHelpSelect } from '../../commands/public/util/presentation.js';
import { handleHouseSkip } from '../../commands/private/event/maison.js';
import { onClaimOvenButton, onUnlockOvenButton, onSkipCookingButton } from '../../commands/private/event/fourneaux.js';
import { claimSugarDrop } from './messageCreate.js';
import { buyShopItem } from '../../utils/shop.js';
import { claimAventDoor } from '../../utils/avent.js';
import { onSelectRecipes, onButtonOpenSelection, onButtonConsume } from '../../commands/private/event/atelier.js';
import { onLeaderboardSelectMenu } from '../../commands/private/event/leaderboard.js';
export default EventBuilder(
    {
        name: 'interactionCreate',
        description: 'Gère les interactions de Biscotti.',
    },
    async (interaction) => {
        if (interaction.isStringSelectMenu()) {
            await onHelpSelect(interaction);
            await onSelectRecipes(interaction);
            await onLeaderboardSelectMenu(interaction);
        }
        
        if (interaction.isButton()) {
            await handleHouseSkip(interaction);
            await claimSugarDrop(interaction);
            await buyShopItem(interaction);
            await onClaimOvenButton(interaction);
            await onSkipCookingButton(interaction);
            await onUnlockOvenButton(interaction);
            await claimAventDoor(interaction);
            await onButtonOpenSelection(interaction);
            await onButtonConsume(interaction);
        }
    }
)