import { EngineGame, PlayerIndex } from '../game-engine/index.js';
import { AbstractTimeControl } from '../time-control/TimeControl.js';
import { isGameInCancelWindow } from './handicap.js';

/**
 * Connect a TimeControl to a Game
 * to allow timeControl switch when player moved,
 * or make game end by time when timeControl emitted elapsed event.
 */
export const bindTimeControlToGame = (game: EngineGame, timeControl: AbstractTimeControl, demerHandicap = 0) => {
    game.prependListener('played', (move, moveIndex, byPlayerIndex) => {
        // Start time control on first move
        if (timeControl.getState() === 'ready') {
            timeControl.start(move.playedAt);
        }

        timeControl.push(byPlayerIndex, move.playedAt);
    });

    game.prependListener('ended', (winner, outcome, date) => {
        timeControl.finish(date);
    });

    game.prependListener('canceled', (date) => {
        timeControl.finish(date);
    });

    // When instanciating a game from data, but chrono elapsed before instanciating (i.e while offline)
    const onElapsed = (playerLostByTime: PlayerIndex, date: Date) => {
        // Game already ended, e.g resigned while clock was elapsing: finish() may emit a late elapsed event
        if (game.isEnded()) {
            return;
        }

        if (playerLostByTime !== game.getCurrentPlayerIndex()) {
            throw new Error('player lose by time is not the one playing…');
        }

        if (isGameInCancelWindow(demerHandicap, game.getMovesHistory().map(({ move }) => move))) {
            game.cancel(date);
        } else {
            game.loseByTime(date);
        }
    };

    if (timeControl.getState() === 'elapsed') {
        onElapsed(timeControl.getStrictElapsedPlayer(), timeControl.getStrictElapsedAt());
    } else {
        timeControl.on('elapsed', onElapsed);
    }
};
