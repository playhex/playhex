<script setup lang="ts">
import { computed, PropType } from 'vue';
import { Player } from '../../../shared/app/models/index.js';
import AppOnlineStatus from './AppOnlineStatus.vue';
import { playerAvatarSrc } from '../../services/defaultAvatar.js';

const props = defineProps({
    player: {
        type: Object as PropType<Player>,
        required: true,
    },
    thumbnail: {
        type: Boolean,
        default: false,
    },
    onlineStatus: {
        type: Boolean,
        default: false,
    },
});

const src = computed(() => playerAvatarSrc(props.player, props.thumbnail));
</script>

<template>
    <span class="player-avatar">
        <img :src :alt="player.pseudo" class="player-avatar-img" />
        <AppOnlineStatus v-if="onlineStatus" :player class="avatar-status-badge" />
    </span>
</template>

<style scoped lang="stylus">
// Default size, override width and height (height = width * cos(30)) from the parent
.player-avatar
    position relative
    display inline-flex
    flex-shrink 0
    width 1em
    height 0.866em

.player-avatar-img
    width 100%
    height 100%
    clip-path polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)
    object-fit cover

.avatar-status-badge
    position absolute
    top 65%
    left 65%
    font-size 0.55em
    line-height 1
    margin 0
</style>
