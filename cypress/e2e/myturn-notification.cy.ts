const hasOnlyClass = (
    $element: JQuery<HTMLElement>,
    classname: 'text-danger' | 'text-primary' | 'text-secondary',
): boolean => [
    'text-danger',
    'text-primary',
    'text-secondary',
].every(
    c => !['text-danger', 'text-primary', 'text-secondary'].includes(classname)
        || $element.hasClass(c) === (c === classname)
    ,
);

const isEmptyHexagon = ($element: JQuery<HTMLElement>): boolean => {
    return $element.find('path').attr('d')?.startsWith('M14 4.577v6.846L8 15l-6-3.577V4.577L8') ?? false;
};

describe('My turn notification', () => {
    it('displays 1 and my color when I must play on a game', () => {
        cy.mockSocketIO();
        cy.intercept('/api/auth/me-or-guest', {
            fixture: 'myturn-notification/single-guest.json',
        });

        cy.visit('/');
        cy.get('header').contains('Guest 1817');

        cy.receivePlayerGamesUpdate('myturn-notification/single-games.json');
        cy.wait(50); // Needs to wait before myTurn count updates, not sure why

        cy.contains('Guest 1817');

        cy.get('.my-turn-notif .btn-my-turn').then($a => {
            if ('1' !== $a.text()) {
                throw new Error('I should have 1 game where it is my turn to play');
            }
        });

        cy.get('.my-turn-notif svg').then($element => {
            if (!hasOnlyClass($element, 'text-primary')) {
                throw new Error('Notification should be blue');
            }

            if (isEmptyHexagon($element)) {
                throw new Error('Hexagon should be filled');
            }
        });
    });

    it('displays 0 and default color, even when I have a canceled game', () => {
        cy.mockSocketIO();
        cy.intercept('/api/auth/me-or-guest', {
            fixture: 'myturn-notification/canceled-guest.json',
        });

        cy.visit('/');

        cy.receivePlayerGamesUpdate('myturn-notification/canceled-games.json');
        cy.wait(50); // Needs to wait before myTurn count updates, not sure why

        cy.contains('Guest 8201');

        cy.get('.my-turn-notif .btn-my-turn').then($a => {
            if ('0' !== $a.text()) {
                throw new Error('I should have no game where it is my turn to play');
            }
        });

        cy.get('.my-turn-notif svg').then($element => {
            if (!hasOnlyClass($element, 'text-secondary')) {
                throw new Error('Notification should be grey');
            }

            if (isEmptyHexagon($element)) {
                throw new Error('Hexagon should be filled');
            }
        });
    });

    it('displays 0 and my color, empty hexagon, when I have a running game, but not my turn', () => {
        cy.mockSocketIO();
        cy.intercept('/api/auth/me-or-guest', {
            fixture: 'myturn-notification/not-my-turn-guest.json',
        });

        cy.visit('/');
        cy.get('header').contains('Guest 3248');

        cy.receivePlayerGamesUpdate('myturn-notification/not-my-turn-games.json');
        cy.wait(50); // Needs to wait before myTurn count updates, not sure why

        cy.contains('Guest 3248');

        cy.get('.my-turn-notif .btn-my-turn').then($a => {
            if ('0' !== $a.text()) {
                throw new Error('I should have no game where it is my turn to play');
            }
        });

        cy.get('.my-turn-notif svg').then($element => {
            if (!hasOnlyClass($element, 'text-danger')) {
                throw new Error('Notification should be red');
            }

            if (!isEmptyHexagon($element)) {
                throw new Error('Hexagon should be empty');
            }
        });
    });

    it('updates my turn when an undo is accepted', () => {
        cy.mockSocketIO();
        cy.intercept('/api/auth/me-or-guest', {
            fixture: 'myturn-notification/single-guest.json',
        });

        cy.visit('/');
        cy.get('header').contains('Guest 1817');

        cy.receivePlayerGamesUpdate('myturn-notification/undo-games.json');
        cy.get('.my-turn-notif .btn-my-turn').should('have.text', '1');

        // I accept opponent takeback of his last move, so it is his turn again
        cy.receiveSocketIoMessage('answerUndo', '0483ba90-2141-4d34-8272-94ecad8325a7', true, ['e6']);
        cy.get('.my-turn-notif .btn-my-turn').should('have.text', '0');
    });

    it('does not take bot games into account', () => {
        cy.visit('/');
        cy.containsGuestPseudo('.menu-top');

        cy.createAIGameWithRandom(false);

        cy
            .contains('h5', 'Play vs AI')
            .closest('.modal-content')
            .contains('Custom')
            .click()

            .closest('.modal-content')
            .contains('More options')
            .click()
        ;

        cy
            .contains('h5', 'Play vs AI')
            .closest('.modal-content')
            .contains(/^First$/)
            .click()
        ;

        cy.submitAIGame();

        cy.contains('TestBot Determinist');

        cy.get('.my-turn-notif .btn-my-turn').then($a => {
            if ('0' !== $a.text()) {
                throw new Error('It displays 0 because bot games should not be displayed here');
            }
        });

        cy.get('.my-turn-notif svg').then($element => {
            if (!hasOnlyClass($element, 'text-secondary')) {
                throw new Error('Notification should be grey (or gray)');
            }

            if (isEmptyHexagon($element)) {
                throw new Error('Hexagon should not be empty');
            }
        });
    });
});
