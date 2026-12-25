const SORTS = {
    newest: ( a, b ) => ( b.createdAt || 0 ) - ( a.createdAt || 0 ),
    oldest: ( a, b ) => ( a.createdAt || 0 ) - ( b.createdAt || 0 ),
    title: ( a, b ) => a.title.localeCompare( b.title, undefined, { numeric: true, sensitivity: 'base' } )
};

export const SORT_OPTIONS = [
    { value: 'newest', label: 'Newest first' },
    { value: 'oldest', label: 'Oldest first' },
    { value: 'title', label: 'Title' }
];

export function getSiteName( { hostname = '' } ) {
    return hostname.replace( /^www\./, '' );
}

// By capture time, unlike the store's own order, so editing a screenshot doesn't move it.
export function findScreenshots( items, { search = '', sort = 'newest' } = {} ) {
    const wanted = search.trim().toLowerCase();
    return items
        .filter( item => item.title.toLowerCase().includes( wanted ) || getSiteName( item ).toLowerCase().includes( wanted ) )
        .sort( SORTS[ sort ] );
}
