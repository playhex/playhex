import assert from 'assert';
import { describe, it } from 'mocha';
import { v4 as uuidv4 } from 'uuid';
import { Player } from '../../../shared/app/models/index.js';
import { pseudoSlug } from '../../../shared/app/pseudoUtils.js';
import ChatPingService from '../../services/ChatPingService.js';
import PlayerRepository from '../../repositories/PlayerRepository.js';

const createPlayer = (pseudo: string, options: Partial<Player> = {}): Player => {
    const player = new Player();

    player.publicId = uuidv4();
    player.pseudo = pseudo;
    player.slug = pseudoSlug(pseudo);
    player.isGuest = false;
    player.isBot = false;
    Object.assign(player, options);

    return player;
};

const createService = (players: Player[]): ChatPingService => {
    const repository = {
        getPlayersBySlugs: (slugs: string[]) => Promise.resolve(players.filter(p => slugs.includes(p.slug))),
    } as unknown as PlayerRepository;

    return new ChatPingService(repository);
};

const pseudos = (players: Player[]): string[] => players.map(p => p.pseudo).sort();

describe('ChatPingService', () => {
    const author = createPlayer('Author');
    const alcalyn = createPlayer('Alcalyn');
    const fooBar = createPlayer('Foo Bar');
    const guest = createPlayer('1234', { isGuest: true });
    const bot = createPlayer('Mohex', { isBot: true });
    const service = createService([author, alcalyn, fooBar, guest, bot]);

    it('returns pinged players', async () => {
        assert.deepStrictEqual(pseudos(await service.getPingedPlayers('hi @alcalyn and @Foo_Bar!', author)), ['Alcalyn', 'Foo Bar']);
    });

    it('ignores unknown players, guests, bots and author', async () => {
        assert.deepStrictEqual(await service.getPingedPlayers('@nobody @1234 @Mohex @Author', author), []);
    });

    it('stops notifying a player pinged too often by the same author', async () => {
        const spammer = createPlayer('Spammer');

        assert.deepStrictEqual(pseudos(await service.getPingedPlayers('@Alcalyn', spammer)), ['Alcalyn']);
        assert.deepStrictEqual(pseudos(await service.getPingedPlayers('@Alcalyn', spammer)), ['Alcalyn']);
        assert.deepStrictEqual(pseudos(await service.getPingedPlayers('@Alcalyn @Foo_Bar', spammer)), ['Foo Bar']);
    });
});
