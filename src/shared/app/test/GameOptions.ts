import { validate } from 'class-validator';
import { GameOptions, GameOptionsTimeControlFischer, OptionsFischer } from '../models/index.js';
import assert from 'assert';

describe('GameOptions', () => {
    it('validate ranked', async () => {
        const options = new GameOptions();

        options.boardsize = 11;
        options.firstPlayer = null;
        options.swapRule = true;

        options.timeControlType = new GameOptionsTimeControlFischer();
        options.timeControlType.family = 'fischer';
        options.timeControlType.options = new OptionsFischer();
        options.timeControlType.options.initialTime = 600000;
        options.timeControlType.options.maxTime = 600000;
        options.timeControlType.options.timeIncrement = 5000;

        options.ranked = true;

        const errors = await validate(options);

        assert.strictEqual(errors.length, 0);
    });

    it('not validate ranked with handicap', async () => {
        const options = new GameOptions();

        options.ranked = true;
        options.presetHandicap = 1;

        const errors = await validate(options);

        assert.ok(errors.some(error => error.property === 'ranked'));
    });

    it('validates handicap by steps of 0.5', async () => {
        const options = new GameOptions();

        options.ranked = false;

        options.presetHandicap = -1.5;
        assert.ok(!(await validate(options)).some(error => error.property === 'presetHandicap'));

        options.presetHandicap = 1.25;
        assert.ok((await validate(options)).some(error => error.property === 'presetHandicap'));

        options.presetHandicap = 1000.5;
        assert.ok((await validate(options)).some(error => error.property === 'presetHandicap'));
    });

    it('not validate ranked with boardsize = 9', async () => {
        const options = new GameOptions();

        options.boardsize = 9;
        options.firstPlayer = null;
        options.swapRule = true;

        options.timeControlType = new GameOptionsTimeControlFischer();
        options.timeControlType.family = 'fischer';
        options.timeControlType.options = new OptionsFischer();
        options.timeControlType.options.initialTime = 600000;
        options.timeControlType.options.maxTime = 600000;
        options.timeControlType.options.timeIncrement = 5000;

        options.ranked = true;

        const errors = await validate(options);

        assert.notStrictEqual(errors.length, 0);
    });

    it('not validate ranked when host wants to play first', async () => {
        const options = new GameOptions();

        options.boardsize = 14;
        options.firstPlayer = 0;
        options.swapRule = true;

        options.timeControlType = new GameOptionsTimeControlFischer();
        options.timeControlType.family = 'fischer';
        options.timeControlType.options = new OptionsFischer();
        options.timeControlType.options.initialTime = 600000;
        options.timeControlType.options.maxTime = 600000;
        options.timeControlType.options.timeIncrement = 5000;

        options.ranked = true;

        const errors = await validate(options);

        assert.notStrictEqual(errors.length, 0);
    });

    it('not validate ranked with swap rule disabled', async () => {
        const options = new GameOptions();

        options.boardsize = 19;
        options.firstPlayer = null;
        options.swapRule = false;

        options.timeControlType = new GameOptionsTimeControlFischer();
        options.timeControlType.family = 'fischer';
        options.timeControlType.options = new OptionsFischer();
        options.timeControlType.options.initialTime = 600000;
        options.timeControlType.options.maxTime = 600000;
        options.timeControlType.options.timeIncrement = 5000;

        options.ranked = true;

        const errors = await validate(options);

        assert.notStrictEqual(errors.length, 0);
    });
});
