import GameStore from '../../store/GameStore.js';
import { Service } from 'typedi';
import { WebsocketControllerInterface } from './index.js';
import { HexSocket } from '../../server.js';
import { getSocketPlayerAllowedToWrite } from '../../oauth/oauthSocket.js';
import Rooms from '../../../shared/app/Rooms.js';
import { instanceToInstance } from '../../../shared/app/class-transformer-custom.js';

@Service()
export default class LobbyWebsocketController implements WebsocketControllerInterface
{
    constructor(
        private gameStore: GameStore,
    ) {}

    onConnection(socket: HexSocket): void
    {
        socket.on('joinGame', async (gameId, answer) => {
            const player = getSocketPlayerAllowedToWrite(socket);

            if (player === null) {
                answer('Player not found');
                return;
            }

            answer(await this.gameStore.playerJoinGame(player, gameId));
        });
    }

    onJoinRoom(socket: HexSocket, room: string)
    {
        if (room !== Rooms.lobby) {
            return;
        }

        // Also returns closed games hosted by this player, so they find back the link to share
        const games = this.gameStore.getWaiting1v1GamesData(socket.data.player);
        socket.emit('lobbyUpdate', games.map(game => instanceToInstance(game, { groups: ['lobby'] })));
    }
}
