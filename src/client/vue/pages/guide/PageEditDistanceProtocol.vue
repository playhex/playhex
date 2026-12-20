<script setup lang="ts">
import { useSeoMeta } from '@unhead/vue';

useSeoMeta({
    title: 'Edit distance protocol',
});
</script>

<template>
    <h1>Edit distance protocol</h1>

    <p>
        A friendly 1v1 game can start from a position the players build,
        instead of an empty board. The game is unranked.
        The swap rule and handicap are turned off.
        The edit distance protocol is a generalisation of the swap rule: the swap rule is equivalent to an edit distance of 1.
    </p>

    <h2>Name a distance</h2>

    <p>
        After both players have joined, one of them is chosen at random.
        That player names an edit distance: how many stones the opening may contain.
        The number can be 0, or as high as the number of cells on the board.
        On 11×11, that is 0 to 121.
    </p>

    <h2>Choose who proposes</h2>

    <p>
        The other player decides who builds the position:
        themselves, or the player who named the distance.
    </p>

    <h2>Place the stones</h2>

    <p>
        The proposer clicks empty cells. Stones alternate, and the first stone is Red.
        The last stone can be undone. The position can be locked before the whole distance is used.
        A distance of 0 is an empty board: the proposer only locks it.
    </p>

    <p>Pass and swap are not available during this opening.</p>

    <h2>Choose a color</h2>

    <p>
        The player who did not propose then chooses Red or Blue.
        Clocks start after that choice.
    </p>

    <p>
        An even number of stones, including zero, leaves Red to move.
        An odd number leaves Blue to move.
        From there the game is ordinary Hex.
    </p>
</template>
