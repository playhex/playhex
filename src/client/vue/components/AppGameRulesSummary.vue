<script setup lang="ts">
import { playerGender } from '../../../shared/app/playerPronouns.js';
import type Player from '../../../shared/app/models/Player.js';
import { IconCheck, IconExclamationTriangleFill } from '../icons.js';
import GameOptions from '../../../shared/app/models/GameOptions.js';
import { PropType } from 'vue';

const props = defineProps({
    gameOptions: {
        type: Object as PropType<GameOptions>,
        required: true,
    },

    host: {
        type: Object as PropType<null | Player>,
        default: null,
    },

    /**
     * Whether custom rules should be more visible, with a warning icon.
     */
    showIcon: {
        type: Boolean,
        required: false,
        default: true,
    },
});

const { swapRule, firstPlayer, presetHandicap, editDistanceProtocol } = props.gameOptions;

let isDefaultRules = swapRule && firstPlayer === null && !presetHandicap && !editDistanceProtocol;
</script>

<template>
    <span class="game-rules" v-if="isDefaultRules">
        <IconCheck v-if="showIcon" class="text-success" />
        <span>{{ $t('game_rules.normal') }}</span>
    </span>

    <span class="game-rules" v-else>
        <IconExclamationTriangleFill v-if="showIcon" class="text-warning" />
        <span v-if="editDistanceProtocol"> {{ ' ' + $t('game_rules.edit_distance') }}</span>
        <span v-if="!editDistanceProtocol && !swapRule"> {{ ' ' + $t('game_rules.no_swap') }}</span>
        <span v-if="0 === firstPlayer"> {{ ' ' + $t('game_rules.host_plays_first', { context: playerGender(host) }) }}</span>
        <span v-if="1 === firstPlayer"> {{ ' ' + $t('game_rules.host_plays_second') }}</span>
        <span v-if="presetHandicap > 0"> {{ ' ' + $t('game_rules.handicap_for_host', { n: presetHandicap }) }}</span>
        <span v-if="presetHandicap < 0"> {{ ' ' + $t('game_rules.handicap_for_opponent', { n: -presetHandicap }) }}</span>
    </span>
</template>

<style lang="stylus" scoped>
.game-rules
    margin 0

span:not(:last-child)::after
    content: ','
</style>
