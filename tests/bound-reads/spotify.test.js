'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

// The player object, its services and the query results follow the public web player build
// web-player_2026-12-25. Every value is invented.
const TOKEN = 'player-token-that-stays-in-the-page';
const QUERY_URL = 'https://api-partner.spotify.com/pathfinder/v2/query';
const FALLBACK_URL = 'https://api-partner.spotify.com/pathfinder/v1/query';
const CDN = 'https://open.spotifycdn.com/cdn/build/web-player/';
const MAIN_SCRIPT = CDN + 'web-player.0a1b2c3d.js';
const SEARCH_SCRIPT = CDN + 'xpui-routes-search.4e5f6a7b.js';
const HASHES = { getAlbum: 'a1'.repeat(32), queryArtistOverview: 'b2'.repeat(32), searchDesktop: 'c3'.repeat(32), fetchPlaylist: 'd4'.repeat(32) };
const uri = (type, letter) => 'spotify:' + type + ':' + letter.repeat(22);
const ALBUM = uri('album', 'A'), ARTIST = uri('artist', 'B'), TRACK = uri('track', 'C'), PLAYLIST = uri('playlist', 'D');
const EPISODE = uri('episode', 'E'), AUDIOBOOK = uri('show', 'F');
const COVER = [{ url: 'https://i.scdn.co/image/cover', width: 640, height: 640 }];
const definition = name => `new l.l("${name}","query","${HASHES[name]}",null);`;
const embed = value => [{ textContent: Buffer.from(JSON.stringify(value)).toString('base64') }];

const track = {
  uri: TRACK, uid: 'internal-uid', name: 'North Pier', duration: { milliseconds: 201000 }, artists: [{ uri: ARTIST, name: 'Harbour Lane' }],
  album: { uri: ALBUM, name: 'Low Tide', images: COVER }
};
const listed = {
  uri: TRACK, name: 'North Pier', duration_ms: 201000, artists: [{ uri: ARTIST, name: 'Harbour Lane' }],
  album_name: 'Low Tide', album_uri: ALBUM, album_cover_url: COVER[0].url
};
const played = {
  id: 'C'.repeat(22), name: 'North Pier', uri: TRACK, duration_ms: 201000, artists: [{ uri: ARTIST, name: 'Harbour Lane' }], album_name: 'Low Tide'
};
const queriedArtists = { items: [{ uri: ARTIST, profile: { name: 'Harbour Lane' } }] };
const queriedTrack = {
  __typename: 'Track', uri: TRACK, name: 'North Pier', trackNumber: 1, playcount: '1234', duration: { totalMilliseconds: 201000 },
  artists: queriedArtists, albumOfTrack: { uri: ALBUM, name: 'Low Tide', coverArt: { sources: COVER } }
};
const playlistEntry = (__typename, data, addedAt = null, addedBy = null) => ({ uid: 'internal-uid', addedAt, addedBy, itemV2: { __typename, data } });
const laptop = { id: 'device-1', name: 'Web Player', type: 'computer', isActive: true, isLocal: true, volume: 0.655 };
const speaker = { id: 'device-2', name: 'Kitchen', type: 'speaker', isActive: false, isLocal: false, volume: -1 };
const playing = {
  timestamp: 1000, context: { uri: ALBUM }, item: track, shuffle: true, repeat: 1, speed: 1, positionAsOfTimestamp: 5000,
  duration: 201000, hasContext: true, isPaused: false, isBuffering: false
};

const replies = {
  profileAttributes: { uri: 'spotify:user:listener', username: 'listener', displayName: 'Lee Stone', accountId: 'internal-account' },
  accountAttributes: { country: 'SE', product: 'premium', 'at-signal': 'internal-signal' },
  fetchLibraryTracks: { items: [{ ...track, addedAt: '2026-02-01T10:00:00Z' }], offset: 40, limit: 20, totalLength: 61 },
  fetchPlaylist: { playlistV2: {
    __typename: 'Playlist', uri: PLAYLIST, name: 'Morning', description: '', revisionId: 'internal-revision',
    images: { items: [{ sources: [...COVER, { url: 'https://i.scdn.co/image/upload', width: null, height: null }] }] },
    ownerV2: { data: { __typename: 'User', uri: 'spotify:user:friend', username: 'friend', name: 'Ana Reed' } },
    content: { __typename: 'PlaylistItemsPage', totalCount: 58, pagingInfo: { offset: 50, limit: 8 }, items: [
      playlistEntry('TrackResponseWrapper', { ...queriedTrack, duration: undefined, trackDuration: queriedTrack.duration },
        { isoString: '2026-01-05T08:00:00Z' }, { data: { __typename: 'User', uri: 'spotify:user:friend', username: 'friend', name: null } }),
      playlistEntry('TrackResponseWrapper', { __typename: 'NotFound' }),
      playlistEntry('EpisodeOrChapterResponseWrapper', { __typename: 'Episode', uri: EPISODE, name: 'Harbour Talk', episodeDuration: { totalMilliseconds: 1800000 } }),
      playlistEntry('PodcastOrAudiobookResponseWrapper', { __typename: 'Audiobook', uri: AUDIOBOOK, name: 'The Tide Table', audiobookDuration: { totalMilliseconds: 7200000 } }),
      playlistEntry('LocalTrackResponseWrapper', { __typename: 'LocalTrack', uri: 'spotify:local:x', name: 'Demo', artistName: 'Lee Stone', albumName: 'Tapes',
        localTrackDuration: { totalMilliseconds: 90000 } }),
      playlistEntry('EpisodeOrChapterResponseWrapper', { __typename: 'Chapter', uri: uri('episode', 'G'), name: 'Chapter One' }),
      { ...playlistEntry('UnknownType'), itemV3: { __typename: 'EntityResponseWrapper', data: { __typename: 'Entity' } } },
      null] }
  } },
  getAlbum: { albumUnion: {
    __typename: 'Album', uri: ALBUM, name: 'Low Tide', type: 'ALBUM', date: { isoString: '2025-05-02T00:00:00Z' }, label: 'Quay Records',
    artists: queriedArtists, coverArt: { sources: COVER }, copyright: { items: [{ type: 'C', text: '2025 Quay Records' }] },
    tracksV2: { totalCount: 9, items: [{ uid: 'internal-uid' }, { uid: 'internal-uid', track: queriedTrack }] }
  } },
  queryArtistOverview: { artistUnion: {
    __typename: 'Artist', uri: ARTIST, profile: { name: 'Harbour Lane', biography: { text: 'A duo.' } },
    stats: { followers: 52000, monthlyListeners: 81000 }, visuals: { avatarImage: { sources: COVER } },
    headerImage: { data: { __typename: 'ImageV2', sources: [{ url: 'https://i.scdn.co/image/header', maxWidth: 2660, maxHeight: 1140 }] } },
    discography: { topTracks: { items: [{ uid: 'internal-uid', track: queriedTrack }] } }
  } },
  searchDesktop: { searchV2: {
    tracksV2: { totalCount: 120, items: [{ item: { __typename: 'TrackResponseWrapper', data: queriedTrack } }] },
    artists: { totalCount: 4, items: [{ data: { __typename: 'Artist', uri: ARTIST, profile: { name: 'Harbour Lane' }, visuals: { avatarImage: null } } }] },
    albumsV2: { totalCount: 7, items: [
      { __typename: 'AlbumResponseWrapper', data: { __typename: 'Album', uri: ALBUM, name: 'Low Tide', artists: queriedArtists, coverArt: { sources: COVER } } },
      { __typename: 'AlbumResponseWrapper', data: { __typename: 'NotFound' } }] },
    playlists: { totalCount: 2, items: [{ data: { __typename: 'Playlist', uri: PLAYLIST, name: 'Morning', description: 'Slow start',
      ownerV2: { data: { __typename: 'User', name: 'Ana Reed' } }, images: { items: [{ sources: COVER }] } } }] }
  } },
  history: {
    limit: 20, next: 'https://api.spotify.com/v1/next', cursors: { after: '1767000000000', before: '1766000000000' },
    items: [{ played_at: '2026-12-01T09:30:00Z', context: { type: 'album', uri: ALBUM },
      track: { id: 'C'.repeat(22), uri: TRACK, name: 'North Pier', duration_ms: 201000, album: { name: 'Low Tide' }, artists: track.artists } },
    { played_at: '2026-12-01T09:20:00Z', context: null,
      track: { id: 'C'.repeat(22), uri: TRACK, name: 'North Pier', duration_ms: 201000, album: { name: 'Low Tide' }, artists: track.artists } }]
  }
};

// Stands in for the running player, which adds its own token and rejects an HTTP failure.
function createPlayer(options) {
  async function send(url, init) {
    const response = await fetch(url, { ...init, headers: { authorization: 'Bearer ' + TOKEN } });
    if (!response.ok || response.type === 'opaqueredirect') throw { status: response.ok ? 0 : response.status };
    return { status: response.status, body: await response.json() };
  }
  const query = async (operation, variables, parameters, headers, address = QUERY_URL) => (await send(address, { method: 'POST', body: JSON.stringify({
    variables, operationName: operation.name, extensions: { persistedQuery: { version: 1, sha256Hash: operation.sha256Hash } }, headers
  }) })).body;
  // Unless the value is null, the player answers an unknown identifier with a second request to an older address.
  async function loader(operation, variables, parameters, headers) {
    const body = await query(operation, variables, parameters, headers);
    if (!body.errors?.some(error => error.message === 'PersistedQueryNotFound')) return body;
    if (operation.value === null) throw Object.assign(new Error('No fallback query'), { name: 'GraphQLFallbackUnavailableError' });
    return query(operation, variables, parameters, headers, FALLBACK_URL);
  }
  const load = async (name, variables) => (await query({ name }, variables)).data;
  const services = {
    UserAPI: { getUser: () => load('profileAttributes', {}) },
    ProductStateAPI: { getValues: () => load('accountAttributes', {}) },
    LibraryAPI: { getTracks: page => load('fetchLibraryTracks', page) },
    ConnectDevicesAPI: {
      getConnectState: () => options.connect === undefined ? { activeDevice: laptop, devices: [laptop, speaker] } : options.connect,
      harmony: { getLastActiveDevice: async () => options.lastActive === undefined ? { id: 'device-1', local: true } : options.lastActive }
    },
    PlayerAPI: {
      getState: () => options.playback === undefined ? playing : options.playback,
      getQueue: () => options.queue || { current: track, queued: [track], nextUp: [{ ...track, uri: 'spotify:local:x', name: 'Demo', album: null }] }
    }
  };
  return {
    username: 'listener', accessToken: TOKEN,
    getSession: () => ({ isAnonymous: 'signedOut' in options ? options.signedOut : false, market: 'SE' }),
    getRegistry: () => ({ resolve: key => services[Symbol.keyFor(key)] }),
    getGraphQLLoader: () => loader,
    getRequestBuilder: () => ({ build() {
      const state = { query: {}, market: { market: 'SE' } };
      const builder = {
        send: () => send(state.host + state.path + '?' + new URLSearchParams({ ...state.query, ...state.market }), { method: state.method }),
        withoutMarket() { state.market = {}; return builder; }
      };
      for (const [name, key] of [['withHost', 'host'], ['withPath', 'path'], ['withMethod', 'method'], ['withQueryParameters', 'query'],
        ['withEndpointIdentifier', 'endpoint']]) builder[name] = value => { state[key] = value; return builder; };
      return builder;
    } })
  };
}

function respond(request) {
  if (request.url === MAIN_SCRIPT) return { text: definition('getAlbum') + definition('queryArtistOverview') + definition('fetchPlaylist') };
  if (request.url === SEARCH_SCRIPT) return { text: definition('searchDesktop') };
  if (request.url.startsWith('https://api.spotify.com/v1/me/player/recently-played?')) return { json: replies.history };
  if (request.url === QUERY_URL) return { json: { data: replies[JSON.parse(request.body).operationName] } };
}

// Edits the reply to one query. The edit may return a replacement for its data.
const change = (name, edit) => ({ respond: request => {
  const reply = respond(request);
  if (request.url !== QUERY_URL || JSON.parse(request.body).operationName !== name) return reply;
  const copy = structuredClone(reply);
  copy.json.data = edit(copy.json.data, copy.json) || copy.json.data;
  return copy;
} });

function createPage(options = {}) {
  const fiber = { memoizedProps: null, child: { memoizedProps: { platform: 'web' }, sibling: { memoizedProps: { platform: createPlayer(options) } } } };
  const root = options.noPlayer ? {} : { __reactContainer$k1: { stateNode: { current: fiber } } };
  return createBoundReadPage({
    app: 'spotify', url: 'https://open.spotify.com/collection/tracks', secrets: [TOKEN, 'internal-'],
    // React's property on the root exists only in the page's own world.
    globals: { document: { getElementById: id => id === 'main' ? root : null } },
    elements: {
      '#main': [{}], '#appServerConfig': embed({ isAnonymous: options.anonymousPage === true }),
      '#__CDN_FILE_URLS__': embed(options.files || { 'build/web-player/web-player.js': MAIN_SCRIPT, 'build/web-player/xpui-routes-search.js': SEARCH_SCRIPT })
    },
    respond: options.respond || respond
  });
}

const HISTORY = 'https://api.spotify.com/v1/me/player/recently-played?';
const VERSION_HEADER = [{ key: 'spotify-app-version', value: '896000000' }];
const noAlbum = { album_name: '', album_uri: '', album_cover_url: '' };
const unsigned = { added_at: '', added_by_uri: '', added_by_name: '' };
const deviceRows = [{ id: 'device-1', name: 'Web Player', type: 'computer', is_active: true, volume_percent: 66 },
  { id: 'device-2', name: 'Kitchen', type: 'speaker', is_active: false, volume_percent: null }];

const reads = [
  { slug: 'get_current_user', sent: [['profileAttributes', {}], ['accountAttributes', {}]],
    data: { user: { uri: 'spotify:user:listener', username: 'listener', display_name: 'Lee Stone', country: 'SE', product: 'premium' } } },
  { slug: 'get_saved_tracks', args: { offset: 40 }, sent: [['fetchLibraryTracks', { offset: 40, limit: 20 }]],
    data: { total: 61, items: [{ added_at: '2026-02-01T10:00:00Z', track: listed }] } },
  { slug: 'get_playlist', args: { uri: PLAYLIST, offset: 50, limit: 8 }, script: MAIN_SCRIPT, headers: [],
    sent: [['fetchPlaylist', { uri: PLAYLIST, offset: 50, limit: 8, enableWatchFeedEntrypoint: false, includeEpisodeContentRatingsV2: false }]],
    data: { playlist: { uri: PLAYLIST, name: 'Morning', description: '', owner_name: 'Ana Reed', owner_uri: 'spotify:user:friend', total_tracks: 58,
      images: [...COVER, { url: 'https://i.scdn.co/image/upload', width: 0, height: 0 }],
      unavailable_tracks: 4, tracks: [{ added_at: '2026-01-05T08:00:00Z', added_by_uri: 'spotify:user:friend', added_by_name: 'friend', track: listed },
        { ...unsigned, track: { uri: EPISODE, name: 'Harbour Talk', duration_ms: 1800000, artists: [], ...noAlbum } },
        { ...unsigned, track: { uri: AUDIOBOOK, name: 'The Tide Table', duration_ms: 7200000, artists: [], ...noAlbum } },
        { ...unsigned, track: { uri: 'spotify:local:x', name: 'Demo', duration_ms: 90000, artists: [{ uri: '', name: 'Lee Stone' }], ...noAlbum, album_name: 'Tapes' } }] } } },
  { slug: 'get_album', args: { uri: ALBUM, offset: 20, limit: 10 }, script: MAIN_SCRIPT, headers: VERSION_HEADER,
    sent: [['getAlbum', { uri: ALBUM, locale: '', offset: 20, limit: 10 }]],
    data: { album: { uri: ALBUM, name: 'Low Tide', type: 'ALBUM', release_date: '2025-05-02T00:00:00Z', label: 'Quay Records', total_tracks: 9,
      artists: listed.artists, cover_url: COVER[0].url, copyrights: ['2025 Quay Records'], unavailable_tracks: 1,
      tracks: [{ uri: TRACK, name: 'North Pier', track_number: 1, duration_ms: 201000, playcount: '1234', artists: listed.artists }] } } },
  { slug: 'get_artist', args: { uri: ARTIST }, script: MAIN_SCRIPT, headers: VERSION_HEADER,
    sent: [['queryArtistOverview', { uri: ARTIST, locale: '', preReleaseV2: false, includeMusicVideoPreviews: false }]],
    data: { artist: { uri: ARTIST, name: 'Harbour Lane', biography: 'A duo.', followers: 52000, monthly_listeners: 81000, avatar_url: COVER[0].url,
      header_url: 'https://i.scdn.co/image/header', top_tracks: [{ ...listed, playcount: '1234' }] } } },
  { slug: 'search', args: { query: 'low "tide" & more', offset: 15, limit: 5 }, script: SEARCH_SCRIPT, headers: [],
    sent: [['searchDesktop', { searchTerm: 'low "tide" & more', offset: 15, limit: 5, numberOfTopResults: 5, includeAudiobooks: false,
      includeArtistHasConcertsField: false, includePreReleases: false, includeAlbumPreReleases: false, includeAuthors: false,
      includeEpisodeContentRatingsV2: false, isPrefix: null, sectionFilters: ['GENERIC'] }]],
    data: { tracks: [listed], artists: [{ uri: ARTIST, name: 'Harbour Lane', avatar_url: '' }],
      albums: [{ uri: ALBUM, name: 'Low Tide', artists: listed.artists, cover_url: COVER[0].url }],
      playlists: [{ uri: PLAYLIST, name: 'Morning', description: 'Slow start', owner_name: 'Ana Reed', image_url: COVER[0].url }],
      totals: { tracks: 120, artists: 4, albums: 7, playlists: 2 } } },
  { slug: 'get_recently_played', args: { limit: 2, before: 1767000000000 }, sent: [], get: HISTORY + 'limit=2&before=1767000000000',
    data: { items: [{ played_at: '2026-12-01T09:30:00Z', track: played, context_uri: ALBUM }, { played_at: '2026-12-01T09:20:00Z', track: played, context_uri: '' }],
      cursors: { before: '1766000000000', after: '1767000000000' } } },
  { slug: 'get_available_devices', sent: [], data: { devices: deviceRows } },
  { slug: 'get_currently_playing', sent: [], data: { active: true, track: played, is_playing: true, progress_ms: 201000 } },
  { slug: 'get_playback_state', sent: [], data: { active: true, state: { is_playing: true, device: deviceRows[0], shuffle_state: true, repeat_state: 'context',
    progress_ms: 201000, track: played, context_uri: ALBUM } } },
  { slug: 'get_queue', sent: [], data: { active: true, currently_playing: played, queue: [played, { ...played, id: '', name: 'Demo', uri: 'spotify:local:x', album_name: '' }] } }
];
const read = slug => reads.find(entry => entry.slug === slug);
const refused = async (options, slug, reason, code = 'RECIPE_DOM_FALLBACK_PENDING', args = read(slug).args) => {
  const { result, requests } = await createPage(options).invoke('spotify.' + slug, args);
  assert.equal(result.success, false, slug);
  assert.equal(result.reason, reason, slug);
  assert.equal(result.code, code, slug);
  return requests;
};

for (const entry of reads) {
  test('spotify.' + entry.slug + ' returns the projected result and passes the shared guards', async () => {
    const page = createPage();
    const { result, requests } = await page.checkGuards('spotify.' + entry.slug, entry.args);
    assert.deepEqual(result.data, entry.data);
    const [script, ...rest] = entry.script ? requests : [null, ...requests];
    if (script) assert.deepEqual([script.source, script.method, script.url, script.credentials], ['page', 'GET', entry.script, 'omit']);
    if (entry.get) assert.deepEqual(rest.map(request => [request.method, request.url]), [['GET', entry.get]]);
    else assert.deepEqual(rest.map(request => [request.method, request.url]), entry.sent.map(() => ['POST', QUERY_URL]));
    entry.sent.forEach(([name, variables], index) => {
      const body = JSON.parse(rest[index].body);
      assert.deepEqual([body.operationName, body.variables], [name, variables]);
      if (entry.script) assert.deepEqual([body.extensions.persistedQuery.sha256Hash, body.headers], [HASHES[name], entry.headers]);
    });
    const { result: elsewhere, requests: none } = await page.run('spotify.' + entry.slug, entry.args, { pageUrl: 'https://unrelated.example/' });
    assert.deepEqual([elsewhere.success, none], [false, []]);
  });
}

test('omitted paging arguments use the documented defaults', async () => {
  for (const [slug, args, limit] of [['get_album', { uri: ALBUM }, 50], ['get_playlist', { uri: PLAYLIST }, 50], ['search', { query: 'tide' }, 10]]) {
    const { result, requests } = await createPage().invoke('spotify.' + slug, args);
    const { variables } = JSON.parse(requests.at(-1).body);
    assert.deepEqual([result.success, variables.offset, variables.limit], [true, 0, limit], slug);
  }
  for (const [args, query] of [[{}, 'limit=20'], [{ after: 1766000000000 }, 'limit=20&after=1766000000000']]) {
    const { result, requests } = await createPage().invoke('spotify.get_recently_played', args);
    assert.deepEqual([result.success, requests.map(request => request.url)], [true, [HISTORY + query]]);
  }
});

test('the reviewed request list names every request the reads send', () => {
  for (const entry of reads) {
    const rules = createPage().handlers['spotify.' + entry.slug].boundRead.requests;
    if (entry.script) assert.equal(rules[0].path, new URL(entry.script).pathname.replace(/\.[0-9a-f]{8}\./, '.*.'));
    assert.deepEqual(rules.flatMap(rule => rule.graphql || []), entry.sent.map(([name]) => name));
    assert.equal(rules.length, (entry.script ? 1 : 0) + (entry.sent.length ? 1 : 0) + (entry.get ? 1 : 0));
  }
});

test('a signed-out player is reported before any query', async () => {
  for (const { slug, script } of reads) {
    const requests = await refused({ signedOut: true }, slug, 'spotify-signed-out', 'RECIPE_LOGGED_OUT');
    assert.deepEqual(requests.map(request => request.url), script ? [script] : []);
    await refused({ signedOut: undefined }, slug, 'spotify-signed-out', 'RECIPE_LOGGED_OUT');
    if (script) assert.deepEqual(await refused({ anonymousPage: true }, slug, 'spotify-signed-out', 'RECIPE_LOGGED_OUT'), []);
  }
});

test('a page without a running player is not read as an empty account', async () => {
  for (const { slug } of reads) await refused({ noPlayer: true }, slug, 'spotify-player-not-ready');
  for (const slug of ['get_available_devices', 'get_currently_playing', 'get_playback_state', 'get_queue']) {
    await refused({ connect: null, playback: null }, slug, 'spotify-player-not-ready');
  }
  await refused({ queue: { current: null, queued: [], nextUp: [] } }, 'get_queue', 'spotify-player-not-ready');
});

test('playback that the player cannot see on another device is not read as silence', async () => {
  const active = { ...speaker, isActive: true };
  const options = { playback: null, queue: { current: null, queued: [], nextUp: [] }, connect: { activeDevice: active, devices: [active] } };
  for (const slug of ['get_currently_playing', 'get_playback_state', 'get_queue']) await refused(options, slug, 'spotify-playback-not-observable');
  const { result } = await createPage(options).invoke('spotify.get_available_devices');
  assert.deepEqual(result.data, { devices: [{ ...deviceRows[1], is_active: true }] });
  const visible = await createPage({ connect: options.connect }).invoke('spotify.get_playback_state');
  assert.deepEqual([visible.result.data.active, visible.result.data.state.device.id], [true, 'device-2']);
});

test('invalid arguments send nothing', async () => {
  const cases = [['get_album', { uri: ARTIST }], ['get_artist', { uri: ARTIST + '?x=1' }], ['get_playlist', { uri: 'spotify:playlist:short' }],
    ['get_album', {}], ['get_album', { uri: ALBUM, limit: 51 }], ['search', { query: '' }], ['search', { query: 'x', token: 'y' }],
    ['get_saved_tracks', { offset: -1 }], ['get_recently_played', { limit: 0 }], ['get_recently_played', { before: 1, after: 2 }]];
  for (const [slug, args] of cases) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await createPage().run('spotify.' + slug, args, { tier });
      assert.deepEqual([result.success, result.code, requests], [false, 'RECIPE_SCHEMA_INVALID', []], slug);
    }
  }
});

test('a response for another item or account is refused', async () => {
  const cases = [
    ['get_current_user', 'profileAttributes', user => { user.username = 'someone-else'; }, 'spotify-user-mismatch'],
    ['get_saved_tracks', 'fetchLibraryTracks', page => { page.offset = 0; }, 'spotify-library-page-mismatch'],
    ['get_playlist', 'fetchPlaylist', data => { data.playlistV2.uri = uri('playlist', 'Z'); }, 'spotify-response-mismatch'],
    ['get_playlist', 'fetchPlaylist', () => ({ playlistV2: { __typename: 'NotFound' } }), 'spotify-response-mismatch'],
    ['get_playlist', 'fetchPlaylist', data => { data.playlistV2.content = { __typename: 'GenericError' }; }, 'spotify-player-read-failed'],
    ['get_album', 'getAlbum', data => { data.albumUnion.uri = uri('album', 'Z'); }, 'spotify-response-mismatch'],
    ['get_album', 'getAlbum', () => ({ albumUnion: { __typename: 'NotFound' } }), 'spotify-response-mismatch'],
    ['get_artist', 'queryArtistOverview', data => { data.artistUnion.uri = uri('artist', 'Z'); }, 'spotify-response-mismatch'],
    ['get_artist', 'queryArtistOverview', () => ({ artistUnion: { __typename: 'GenericError' } }), 'spotify-response-mismatch'],
    ['get_artist', 'queryArtistOverview', data => { delete data.artistUnion.discography.topTracks; }, 'spotify-artist-top-tracks-unavailable'],
    ['search', 'searchDesktop', () => ({}), 'spotify-response-mismatch'],
    ['search', 'searchDesktop', data => { delete data.searchV2.playlists; }, 'spotify-player-read-failed']
  ];
  for (const [slug, name, edit, reason] of cases) await refused(change(name, edit), slug, reason);
  await refused({ respond: () => ({ json: { error: { status: 200 } } }) }, 'get_recently_played', 'spotify-player-read-failed');
  await refused({ respond: () => ({ status: 202, json: replies.history }) }, 'get_recently_played', 'spotify-play-history-unavailable');
});

test('errors beside partial data are refused', async () => {
  const cases = [
    ['get_album', 'getAlbum', data => { Object.assign(data.albumUnion, { label: null, tracksV2: { totalCount: 0, items: [] } }); }],
    ['get_artist', 'queryArtistOverview', data => { data.artistUnion.stats.followers = null; }],
    ['get_playlist', 'fetchPlaylist', data => { data.playlistV2.content.items.fill(null); }],
    ['search', 'searchDesktop', data => { for (const section of Object.values(data.searchV2)) Object.assign(section, { totalCount: 0, items: [] }); }]
  ];
  for (const [slug, name, edit] of cases) {
    await refused(change(name, (data, reply) => { edit(data); reply.errors = [{ message: 'Timeout' }]; }), slug, 'spotify-query-error');
  }
});

test('details that Spotify leaves out are empty and do not fail the read', async () => {
  const data = async (slug, name, edit) => {
    const { result } = await createPage(change(name, edit)).invoke('spotify.' + slug, read(slug).args);
    assert.equal(result.success, true, slug + ' ' + result.reason);
    return result.data;
  };
  const { album } = await data('get_album', 'getAlbum', ({ albumUnion }) => {
    Object.assign(albumUnion, { date: null, coverArt: null, copyright: null, label: null });
    albumUnion.tracksV2.items[1].track.playcount = null;
  });
  const complete = read('get_album').data.album;
  assert.deepEqual(album, { ...complete, release_date: '', cover_url: '', copyrights: [], label: '', tracks: [{ ...complete.tracks[0], playcount: '' }] });
  const { artist } = await data('get_artist', 'queryArtistOverview', ({ artistUnion }) => {
    artistUnion.profile.biography = null;
    Object.assign(artistUnion, { headerImage: null, visuals: { avatarImage: null }, stats: { followers: null, monthlyListeners: null } });
    const [{ track: top }] = artistUnion.discography.topTracks.items;
    top.albumOfTrack.coverArt = null;
    top.playcount = null;
  });
  assert.deepEqual(artist, { ...read('get_artist').data.artist, biography: '', followers: 0, monthly_listeners: 0, avatar_url: '', header_url: '',
    top_tracks: [{ ...listed, album_cover_url: '', playcount: '' }] });
  const found = await data('search', 'searchDesktop', ({ searchV2 }) => {
    searchV2.tracksV2.items[0].item.data.albumOfTrack = null;
    searchV2.artists.items[0].data.visuals = null;
    searchV2.albumsV2.items[0].data.coverArt = null;
    Object.assign(searchV2.playlists.items[0].data, { ownerV2: null, images: null, description: null });
  });
  const expected = read('search').data;
  assert.deepEqual(found, { ...expected, tracks: [{ ...listed, ...noAlbum }], albums: [{ ...expected.albums[0], cover_url: '' }],
    playlists: [{ ...expected.playlists[0], description: '', owner_name: '', image_url: '' }] });
});

test('an empty playlist page keeps the total and leaves missing details empty', async () => {
  const { result } = await createPage(change('fetchPlaylist', ({ playlistV2 }) => {
    Object.assign(playlistV2, { description: null, images: { items: null }, ownerV2: { data: { __typename: 'NotFound' } } });
    playlistV2.content.items = [];
  })).invoke('spotify.get_playlist', { uri: PLAYLIST, offset: 100 });
  assert.deepEqual(result.data.playlist, { ...read('get_playlist').data.playlist, owner_name: '', owner_uri: '', images: [], unavailable_tracks: 0, tracks: [] });
  const sparse = await createPage(change('fetchPlaylist', ({ playlistV2: { content: { items: [song, , , audiobook, local] } } }) => {
    song.itemV2.data.albumOfTrack = null;
    audiobook.itemV2.data.audiobookDuration = null;
    Object.assign(local.itemV2.data, { artistName: null, albumName: null, localTrackDuration: null });
  })).invoke('spotify.get_playlist', read('get_playlist').args);
  const [song, , audiobook, local] = sparse.result.data.playlist.tracks.map(({ track }) => track);
  assert.deepEqual(song, { ...listed, ...noAlbum });
  assert.equal(audiobook.duration_ms, 0);
  assert.deepEqual(local, { uri: 'spotify:local:x', name: 'Demo', duration_ms: 0, artists: [{ uri: '', name: '' }], ...noAlbum });
});

test('a player script as large as the current one is accepted', async () => {
  const text = respond({ url: MAIN_SCRIPT }).text + ' '.repeat(5375319);
  for (const slug of ['get_album', 'get_artist', 'get_playlist']) {
    const { result } = await createPage({ respond: request => request.url === MAIN_SCRIPT ? { text } : respond(request) }).run('spotify.' + slug, read(slug).args);
    assert.equal(result.success, true, slug + ' ' + result.reason);
  }
});

test('a stale or missing query identifier is reported as such', async () => {
  const script = text => ({ respond: request => request.url === MAIN_SCRIPT ? { text } : respond(request) });
  await refused({ files: {} }, 'get_album', 'spotify-player-script-unavailable');
  await refused(script('"getAlbum","mutation","' + HASHES.getAlbum + '"'), 'get_album', 'spotify-query-hash-unavailable');
  await refused(script(definition('getAlbum') + definition('getAlbum').replaceAll('a1', 'e5')), 'get_album', 'spotify-query-hash-unavailable');
  for (const url of ['https://cdn.unrelated.example/web-player.js', CDN + 'other.txt', SEARCH_SCRIPT]) {
    const files = { 'build/web-player/web-player.js': url };
    for (const slug of ['get_album', 'get_artist', 'get_playlist']) assert.deepEqual(await refused({ files }, slug, 'unreviewed-request', 'RECIPE_SCHEMA_INVALID'), []);
  }
  const files = { 'build/web-player/xpui-routes-search.js': MAIN_SCRIPT };
  assert.deepEqual(await refused({ files }, 'search', 'unreviewed-request', 'RECIPE_SCHEMA_INVALID'), []);
  const unknown = change('getAlbum', (data, reply) => { reply.errors = [{ message: 'PersistedQueryNotFound' }]; });
  const requests = await refused(unknown, 'get_album', 'spotify-query-not-found');
  assert.deepEqual(requests.map(request => request.url), [MAIN_SCRIPT, QUERY_URL]);
});

test('an HTTP failure of the player request keeps its status', async () => {
  for (const slug of ['get_album', 'get_playlist', 'get_recently_played']) {
    for (const status of [403, 429, 500]) {
      const { result } = await createPage({ respond: request => request.url.startsWith(CDN) ? respond(request) : { status } }).invoke('spotify.' + slug, read(slug).args);
      assert.deepEqual([result.success, result.status, result.data], [false, status, undefined], slug);
    }
  }
});

test('an idle, paused or advertising player is described as it is', async () => {
  const data = async (options, slug) => (await createPage(options).invoke('spotify.' + slug)).result.data;
  assert.deepEqual(await data({ playback: null }, 'get_currently_playing'), { active: true, track: null, is_playing: false, progress_ms: 0 });
  assert.deepEqual(await data({ playback: { ...playing, item: null } }, 'get_playback_state'), { state: null, active: true });
  assert.deepEqual(await data({ playback: null, queue: { current: null, queued: [], nextUp: [] } }, 'get_queue'), { active: true, currently_playing: null, queue: [] });
  const paused = { playback: { ...playing, isPaused: true, shuffle: false, repeat: 2 } };
  const { active, state } = await data(paused, 'get_playback_state');
  assert.deepEqual([active, state.is_playing, state.progress_ms, state.shuffle_state, state.repeat_state, state.device], [true, false, 5000, false, 'track', deviceRows[0]]);
  assert.deepEqual(await data(paused, 'get_currently_playing'), { active: true, track: played, is_playing: false, progress_ms: 5000 });
  for (const waiting of [{ isBuffering: true }, { hasContext: false }]) {
    assert.equal((await data({ playback: { ...playing, ...waiting } }, 'get_currently_playing')).progress_ms, 5000);
  }
  const episode = await data({ playback: { ...playing, item: { ...track, uri: EPISODE } } }, 'get_currently_playing');
  assert.deepEqual(episode.track, { ...played, uri: EPISODE, id: 'E'.repeat(22) });
  const ad = await data({ playback: { ...playing, item: { uri: 'spotify:ad:1', title: 'Advertisement', duration: { milliseconds: 30000 } } } }, 'get_currently_playing');
  assert.deepEqual(ad.track, { id: '', name: 'Advertisement', uri: 'spotify:ad:1', duration_ms: 30000, artists: [], album_name: '' });
});

test('a session that the player claims for this tab is not an active device', async () => {
  // The player promotes its own device, paused on the last track, when no device is active.
  const paused = { ...playing, isPaused: true };
  for (const options of [{ playback: paused, lastActive: { id: 'device-1', local: true, is_active: true, has_inactive_player_state: true } },
    { playback: null, queue: { current: null, queued: [], nextUp: [] }, lastActive: null }]) {
    const { result } = await createPage(options).invoke('spotify.get_playback_state');
    assert.equal(result.data.active, false);
    if (options.playback) assert.deepEqual([result.data.state.is_playing, result.data.state.device, result.data.state.track], [false, null, played]);
    else assert.equal(result.data.state, null);
    for (const slug of ['get_currently_playing', 'get_queue']) {
      // On an active device, the same playback differs only in the flag.
      const idle = await createPage(options).invoke('spotify.' + slug);
      const held = await createPage({ ...options, lastActive: undefined }).invoke('spotify.' + slug);
      assert.deepEqual([idle.result.data, held.result.data.active], [{ ...held.result.data, active: false }, true], slug);
    }
    const { result: listing } = await createPage(options).invoke('spotify.get_available_devices');
    assert.deepEqual(listing.data.devices.map(device => device.is_active), [false, false]);
  }
});

test('progress follows the clock while a track plays', async () => {
  const { result } = await createPage({ playback: { ...playing, timestamp: Date.now() - 10000, speed: 2 } }).run('spotify.get_currently_playing');
  assert.ok(result.data.progress_ms >= 25000 && result.data.progress_ms < 60000, String(result.data.progress_ms));
});
