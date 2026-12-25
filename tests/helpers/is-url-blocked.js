const { findMatchingEntries } = require( '../../src/service-worker' );

const isUrlBlocked = ( address, blockedList ) => findMatchingEntries( address, blockedList ).length > 0;

module.exports = { isUrlBlocked };
