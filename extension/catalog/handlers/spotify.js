(function (global) {
  'use strict';

  /**
   * Spotify page-bearer read head.
   *
   * The web player keeps its bearer token in page memory, and its token endpoint expects a
   * one-time code that only the player should produce. These reads ask the running player
   * instead: its services answer from memory or send the request, and no token is read.
   * Playback mutations stay guarded until their request shapes are confirmed live.
   */

  var ORIGIN = 'https://open.spotify.com';
  var SERVICE = 'open.spotify.com';
  var INT_LIMIT = 9007199254740991;

  var EMPTY_PARAMS = schema({});
  var URI_PARAMS = schema({
    uri: { type: 'string', minLength: 1, description: 'Spotify URI' }
  }, ['uri']);
  var ALBUM_PARAMS = schema({
    uri: { type: 'string', minLength: 1, description: 'Spotify album URI' },
    offset: integerSchema('Track offset for pagination', 0),
    limit: integerSchema('Maximum tracks to return', 1, 50)
  }, ['uri']);
  var PLAYLIST_PARAMS = schema({
    uri: { type: 'string', minLength: 1, description: 'Spotify playlist URI' },
    offset: integerSchema('Track offset for pagination', 0),
    limit: integerSchema('Maximum tracks to return', 1, 100)
  }, ['uri']);
  var SAVED_TRACKS_PARAMS = schema({
    limit: integerSchema('Maximum number of tracks to return', 1, 50),
    offset: integerSchema('Index of the first track to return', 0)
  });
  var RECENTLY_PLAYED_PARAMS = schema({
    limit: integerSchema('Number of items to return', 1, 50),
    before: integerSchema('Unix timestamp in milliseconds before this time', -INT_LIMIT, INT_LIMIT),
    after: integerSchema('Unix timestamp in milliseconds after this time', -INT_LIMIT, INT_LIMIT)
  });
  var SEARCH_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Search query text' },
    limit: integerSchema('Maximum number of results per type', 1, 50),
    offset: integerSchema('Result offset for pagination', 0)
  }, ['query']);
  var DEVICE_PARAMS = schema({
    device_id: { type: 'string', description: 'Spotify playback device ID' }
  });
  var QUEUE_PARAMS = schema({
    uri: { type: 'string', minLength: 1, description: 'Spotify URI of the track or episode to add' },
    device_id: { type: 'string', description: 'Spotify playback device ID' }
  }, ['uri']);
  var SEEK_PARAMS = schema({
    position_ms: integerSchema('Position in milliseconds to seek to', -INT_LIMIT, INT_LIMIT),
    device_id: { type: 'string', description: 'Spotify playback device ID' }
  }, ['position_ms']);
  var REPEAT_PARAMS = schema({
    state: { type: 'string', enum: ['off', 'context', 'track'], description: 'Repeat mode' },
    device_id: { type: 'string', description: 'Spotify playback device ID' }
  }, ['state']);
  var VOLUME_PARAMS = schema({
    volume_percent: integerSchema('Volume percentage to set', 0, 100),
    device_id: { type: 'string', description: 'Spotify playback device ID' }
  }, ['volume_percent']);
  var START_PARAMS = schema({
    context_uri: { type: 'string', description: 'Spotify URI of the context to play' },
    uris: { type: 'array', items: { type: 'string' }, description: 'Spotify track URIs to play' },
    offset: integerSchema('Zero-based track position within the context', -INT_LIMIT, INT_LIMIT),
    position_ms: integerSchema('Position in milliseconds within the track', -INT_LIMIT, INT_LIMIT),
    device_id: { type: 'string', description: 'Spotify playback device ID' }
  });
  var SHUFFLE_PARAMS = schema({
    state: { type: 'boolean', description: 'Whether to enable shuffle mode' },
    device_id: { type: 'string', description: 'Spotify playback device ID' }
  }, ['state']);
  var TRANSFER_PARAMS = schema({
    device_id: { type: 'string', minLength: 1, description: 'Spotify playback device ID' },
    play: { type: 'boolean', description: 'Whether to start playback on the target device' }
  }, ['device_id']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function integerSchema(description, min, max) {
    return {
      type: 'integer',
      minimum: min === undefined ? -INT_LIMIT : min,
      maximum: max === undefined ? INT_LIMIT : max,
      description: description
    };
  }

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  function fallback(slug, reason) {
    return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
      slug: slug,
      reason: reason || 'spotify-page-read-unavailable',
      fellBackToDom: true
    });
  }

  var QUERIES = {
    get_album: { name: 'getAlbum', script: 'build/web-player/web-player.js' },
    get_artist: { name: 'queryArtistOverview', script: 'build/web-player/web-player.js' },
    get_playlist: { name: 'fetchPlaylist', script: 'build/web-player/web-player.js' },
    search: { name: 'searchDesktop', script: 'build/web-player/xpui-routes-search.js' }
  };
  var URI_TYPES = { get_album: 'album', get_artist: 'artist', get_playlist: 'playlist' };

  // The player's scripts carry the identifier of each persisted query.
  function playerScript(name) {
    return { method: 'GET', origin: 'https://open.spotifycdn.com', path: '/cdn/build/web-player/' + name + '.*.js', credentials: 'omit' };
  }

  function playerQueries(names) {
    return {
      method: 'POST', origin: 'https://api-partner.spotify.com', path: '/pathfinder/v2/query', graphql: names,
      purpose: 'The player loads this data with a persisted GraphQL query.'
    };
  }

  // Runs in the isolated world. The identifiers change with each player release, so the
  // current one comes from the script that the open page lists.
  async function readQueryHashInPage(request) {
    var kit = FsbPageKit.open(request);
    function embedded(id) {
      var element = document.getElementById(id);
      try { return JSON.parse(atob(element.textContent)); } catch (_err) { return {}; }
    }
    if (embedded('appServerConfig').isAnonymous === true) { return kit.failure('spotify-signed-out', 'RECIPE_LOGGED_OUT'); }
    var url = embedded('__CDN_FILE_URLS__')[request.script];
    if (typeof url !== 'string') { return kit.failure('spotify-player-script-unavailable'); }
    var script = await kit.fetchText(url, { headers: { Accept: '*/*' } });
    if (!script.success) { return script; }
    var hashes = Array.from(script.text.matchAll(new RegExp('"' + request.name + '","query","([0-9a-f]{64})"', 'g')), function (match) { return match[1]; });
    return new Set(hashes).size === 1 ? { success: true, status: 200, data: hashes[0] } : kit.failure('spotify-query-hash-unavailable');
  }

  // Runs in the MAIN world, where the player's services live. It must stay self-contained.
  async function readPlayerInPage(request) {
    var args = request.args;

    function refuse(reason, code) { return { refused: reason, code: code }; }

    // The services sit on the props of a component close to the React root.
    function findPlatform() {
      var root = document.getElementById('main');
      var key = root && Object.keys(root).find(function (name) { return name.startsWith('__reactContainer$'); });
      var queue = key ? [root[key].stateNode.current] : [];
      for (var i = 0; i < queue.length && i < 500; i += 1) {
        var fiber = queue[i];
        var platform = fiber.memoizedProps && fiber.memoizedProps.platform;
        if (platform && typeof platform.getRegistry === 'function') { return platform; }
        if (fiber.child) { queue.push(fiber.child); }
        if (fiber.sibling) { queue.push(fiber.sibling); }
      }
      return null;
    }

    function service(name) { return platform.getRegistry().resolve(Symbol.for(name)); }

    function firstUrl(sources) { return (sources && sources[0] && sources[0].url) || ''; }

    function imageUrl(image) { return firstUrl(image && image.sources); }

    function named(list) {
      return (list || []).map(function (entry) { return { uri: entry.uri, name: entry.name }; });
    }

    // Player and play-history entries. An advertisement has a title instead of a name.
    function playedTrack(item, durationMs) {
      var id = /^spotify:(?:track|episode):([A-Za-z0-9]{22})$/.exec(item.uri);
      return {
        id: id ? id[1] : '', name: item.name || item.title || '', uri: item.uri, duration_ms: durationMs,
        artists: named(item.artists), album_name: (item.album && item.album.name) || ''
      };
    }

    function playingTrack(item) { return item ? playedTrack(item, item.duration.milliseconds) : null; }

    function profiles(section) {
      return section.items.map(function (artist) { return { uri: artist.uri, name: artist.profile.name }; });
    }

    // Tracks as the query service returns them.
    function queriedTrack(track) {
      var album = track.albumOfTrack || {};
      return {
        uri: track.uri, name: track.name, duration_ms: track.duration.totalMilliseconds, artists: profiles(track.artists),
        album_name: album.name || '', album_uri: album.uri || '', album_cover_url: imageUrl(album.coverArt)
      };
    }

    // A playlist entry. Each kind names its duration differently, and a local file has plain names.
    function playlistTrack(wrapper) {
      var data = (wrapper && wrapper.data) || {};
      var durations = { Track: data.trackDuration, Episode: data.episodeDuration, Audiobook: data.audiobookDuration, LocalTrack: data.localTrackDuration };
      if (!Object.hasOwn(durations, data.__typename)) { return null; }
      var isLocal = data.__typename === 'LocalTrack';
      return queriedTrack({
        uri: data.uri, name: data.name, duration: durations[data.__typename] || { totalMilliseconds: 0 },
        artists: isLocal ? { items: [{ uri: '', profile: { name: data.artistName || '' } }] } : data.artists || { items: [] },
        albumOfTrack: isLocal ? { name: data.albumName } : data.albumOfTrack
      });
    }

    async function query(variables) {
      var headers = ['get_album', 'get_artist'].includes(request.action) ? [{ key: 'spotify-app-version', value: '896000000' }] : [];
      // With a null value, the player does not answer an unknown identifier with a second request. Chrome leaves
      // null properties out of the arguments of a page function, so it is set here.
      var definition = Object.assign({}, request.definition, { value: null });
      var body = await platform.getGraphQLLoader()(definition, variables, {}, headers);
      // Errors can come with partial data, which must not pass for an empty result.
      if (body && body.errors && body.errors.length !== 0) { throw refuse('spotify-query-error'); }
      return (body && body.data) || {};
    }

    // With no active device, the player claims the last session, paused, and shows this tab as active.
    async function hasActiveDevice() {
      var device = await service('ConnectDevicesAPI').harmony.getLastActiveDevice();
      return !!device && !device.has_inactive_player_state;
    }

    function deviceOf(device, isActive) {
      return {
        id: device.id, name: device.name, type: device.type, is_active: isActive,
        volume_percent: device.volume < 0 ? null : Math.round(device.volume * 100)
      };
    }

    // The same arithmetic as the player's own progress bar.
    function progress(state) {
      var position = state.positionAsOfTimestamp;
      if (state.hasContext && !state.isPaused && !state.isBuffering) {
        position = Math.min(position + (Date.now() - state.timestamp) * (state.speed || 0), state.duration);
      }
      return Math.round(position);
    }

    var reads = {
      get_current_user: async function () {
        var user = await service('UserAPI').getUser();
        var product = await service('ProductStateAPI').getValues();
        if (!user || !user.username || user.username !== platform.username) { return refuse('spotify-user-mismatch'); }
        return { user: { uri: user.uri, username: user.username, display_name: user.displayName || '',
          country: product.country || '', product: product.product || '' } };
      },

      get_saved_tracks: async function () {
        var offset = args.offset || 0;
        var page = await service('LibraryAPI').getTracks({ offset: offset, limit: args.limit || 20 });
        if (page.offset !== offset) { return refuse('spotify-library-page-mismatch'); }
        return { total: page.totalLength, items: page.items.map(function (item) {
          return { added_at: item.addedAt || '', track: {
            uri: item.uri, name: item.name, duration_ms: item.duration.milliseconds, artists: named(item.artists),
            album_name: item.album.name, album_uri: item.album.uri, album_cover_url: firstUrl(item.album.images)
          } };
        }) };
      },

      get_playlist: async function () {
        var playlist = (await query({ uri: args.uri, offset: args.offset || 0, limit: args.limit || 50,
          enableWatchFeedEntrypoint: false, includeEpisodeContentRatingsV2: false })).playlistV2;
        if (!playlist || playlist.__typename !== 'Playlist' || playlist.uri !== args.uri) { return refuse('spotify-response-mismatch'); }
        var owner = (playlist.ownerV2 && playlist.ownerV2.data) || {};
        var tracks = [];
        playlist.content.items.forEach(function (item) {
          var track = item && playlistTrack(item.itemV2);
          if (!track) { return; }
          var addedBy = (item.addedBy && item.addedBy.data) || {};
          tracks.push({ added_at: (item.addedAt && item.addedAt.isoString) || '', added_by_uri: addedBy.uri || '',
            added_by_name: addedBy.name || addedBy.username || '', track: track });
        });
        return { playlist: {
          uri: playlist.uri, name: playlist.name, description: playlist.description || '',
          owner_name: owner.name || owner.username || '', owner_uri: owner.uri || '',
          total_tracks: playlist.content.totalCount,
          images: ((playlist.images && playlist.images.items) || []).flatMap(function (image) { return image.sources; })
            .map(function (source) { return { url: source.url, width: source.width || 0, height: source.height || 0 }; }),
          unavailable_tracks: playlist.content.items.length - tracks.length,
          tracks: tracks
        } };
      },

      get_album: async function () {
        var album = (await query({ uri: args.uri, locale: '', offset: args.offset || 0, limit: args.limit || 50 })).albumUnion;
        if (!album || album.__typename !== 'Album' || album.uri !== args.uri) { return refuse('spotify-response-mismatch'); }
        // The player's album page skips an entry without a track, too.
        var entries = album.tracksV2.items.filter(function (item) { return item.track; });
        return { album: {
          uri: album.uri, name: album.name, type: album.type, release_date: (album.date && album.date.isoString) || '', label: album.label || '',
          total_tracks: album.tracksV2.totalCount, artists: profiles(album.artists), cover_url: imageUrl(album.coverArt),
          copyrights: (album.copyright ? album.copyright.items : []).map(function (item) { return item.text; }),
          unavailable_tracks: album.tracksV2.items.length - entries.length,
          tracks: entries.map(function (item) {
            var track = item.track;
            return { uri: track.uri, name: track.name, track_number: track.trackNumber,
              duration_ms: track.duration.totalMilliseconds, playcount: track.playcount || '', artists: profiles(track.artists) };
          })
        } };
      },

      get_artist: async function () {
        var artist = (await query({ uri: args.uri, locale: '', preReleaseV2: false, includeMusicVideoPreviews: false })).artistUnion;
        if (!artist || artist.__typename !== 'Artist' || artist.uri !== args.uri) { return refuse('spotify-response-mismatch'); }
        var top = artist.discography.topTracks;
        if (!top || !Array.isArray(top.items)) { return refuse('spotify-artist-top-tracks-unavailable'); }
        return { artist: {
          uri: artist.uri, name: artist.profile.name, biography: (artist.profile.biography && artist.profile.biography.text) || '',
          followers: artist.stats.followers || 0, monthly_listeners: artist.stats.monthlyListeners || 0,
          avatar_url: imageUrl(artist.visuals && artist.visuals.avatarImage), header_url: imageUrl(artist.headerImage && artist.headerImage.data),
          top_tracks: top.items.map(function (item) {
            return Object.assign(queriedTrack(item.track), { playcount: item.track.playcount || '' });
          })
        } };
      },

      search: async function () {
        var found = (await query({
          searchTerm: args.query, offset: args.offset || 0, limit: args.limit || 10, numberOfTopResults: 5,
          includeAudiobooks: false, includeArtistHasConcertsField: false, includePreReleases: false,
          includeAlbumPreReleases: false, includeAuthors: false, includeEpisodeContentRatingsV2: false,
          isPrefix: null, sectionFilters: ['GENERIC']
        })).searchV2;
        if (!found) { return refuse('spotify-response-mismatch'); }
        function hits(section, typename, map) {
          return section.items.map(function (item) { return (item.item || item).data; })
            .filter(function (data) { return data && data.__typename === typename; }).map(map);
        }
        return {
          tracks: hits(found.tracksV2, 'Track', queriedTrack),
          artists: hits(found.artists, 'Artist', function (artist) {
            return { uri: artist.uri, name: artist.profile.name, avatar_url: imageUrl(artist.visuals && artist.visuals.avatarImage) };
          }),
          albums: hits(found.albumsV2, 'Album', function (album) {
            return { uri: album.uri, name: album.name, artists: profiles(album.artists), cover_url: imageUrl(album.coverArt) };
          }),
          playlists: hits(found.playlists, 'Playlist', function (playlist) {
            var owner = playlist.ownerV2 && playlist.ownerV2.data;
            return { uri: playlist.uri, name: playlist.name, description: playlist.description || '',
              owner_name: (owner && owner.name) || '', image_url: imageUrl(playlist.images && playlist.images.items[0]) };
          }),
          totals: { tracks: found.tracksV2.totalCount, artists: found.artists.totalCount,
            albums: found.albumsV2.totalCount, playlists: found.playlists.totalCount }
        };
      },

      get_recently_played: async function () {
        var parameters = { limit: args.limit || 20 };
        ['before', 'after'].forEach(function (name) { if (args[name] !== undefined) { parameters[name] = args[name]; } });
        var response = await platform.getRequestBuilder().build().withHost('https://api.spotify.com/v1')
          .withPath('/me/player/recently-played').withMethod('GET').withQueryParameters(parameters).withoutMarket()
          .withEndpointIdentifier('/me/player/recently-played').send();
        if (response.status !== 200) { return refuse('spotify-play-history-unavailable'); }
        var cursors = response.body.cursors || {};
        return {
          items: response.body.items.map(function (item) {
            return { played_at: item.played_at, track: playedTrack(item.track, item.track.duration_ms),
              context_uri: (item.context && item.context.uri) || '' };
          }),
          cursors: { before: cursors.before || null, after: cursors.after || null }
        };
      },

      get_available_devices: async function () {
        var active = await hasActiveDevice();
        return { devices: connect.devices.map(function (device) { return deviceOf(device, active && device.isActive); }) };
      },

      get_currently_playing: async function () {
        return { active: await hasActiveDevice(), track: playingTrack(playback && playback.item),
          is_playing: !!playback && !!playback.item && !playback.isPaused, progress_ms: playback && playback.item ? progress(playback) : 0 };
      },

      get_playback_state: async function () {
        var active = await hasActiveDevice();
        if (!playback || !playback.item) { return { state: null, active: active }; }
        return { active: active, state: {
          is_playing: !playback.isPaused, device: active && connect.activeDevice ? deviceOf(connect.activeDevice, true) : null,
          shuffle_state: playback.shuffle, repeat_state: ['off', 'context', 'track'][playback.repeat],
          progress_ms: progress(playback), track: playingTrack(playback.item), context_uri: (playback.context && playback.context.uri) || ''
        } };
      },

      get_queue: async function () {
        var queue = service('PlayerAPI').getQueue();
        if (playback && playback.item && !queue.current) { return refuse('spotify-player-not-ready'); }
        return { active: await hasActiveDevice(), currently_playing: playingTrack(queue.current),
          queue: queue.queued.concat(queue.nextUp).map(playingTrack) };
      }
    };

    var platform = findPlatform();
    if (!platform) { return refuse('spotify-player-not-ready'); }
    if (platform.getSession().isAnonymous !== false) { return refuse('spotify-signed-out', 'RECIPE_LOGGED_OUT'); }
    try {
      if (request.fromMemory) {
        var connect = service('ConnectDevicesAPI').getConnectState();
        var playback = service('PlayerAPI').getState();
        // Until the player connects, an empty state does not mean that nothing is playing.
        if (!connect) { return refuse('spotify-player-not-ready'); }
        // Nor does it while another device is active: its playback can be hidden or still loading.
        if (!playback && connect.activeDevice && !connect.activeDevice.isLocal && request.action !== 'get_available_devices') {
          return refuse('spotify-playback-not-observable');
        }
      }
      var data = await reads[request.action]();
      return data.refused ? data : { success: true, status: 200, data: data };
    } catch (error) {
      if (error && error.refused) { return error; }
      if (error && error.status >= 400) { return { success: false, status: error.status }; }
      return refuse(error && error.name === 'GraphQLFallbackUnavailableError' ? 'spotify-query-not-found' : 'spotify-player-read-failed');
    }
  }

  async function readPlayer(action, fromMemory, args, ctx) {
    if (URI_TYPES[action] && !new RegExp('^spotify:' + URI_TYPES[action] + ':[A-Za-z0-9]{22}$').test(args.uri)) {
      return ctx.failure('invalid-spotify-uri', 'RECIPE_SCHEMA_INVALID');
    }
    if (args.before !== undefined && args.after !== undefined) {
      return ctx.failure('spotify-accepts-one-cursor', 'RECIPE_SCHEMA_INVALID');
    }
    var definition = null;
    if (QUERIES[action]) {
      var hash = await ctx.runInPage(readQueryHashInPage, QUERIES[action]);
      if (!hash.success) { return hash; }
      definition = { name: QUERIES[action].name, operation: 'query', sha256Hash: hash.data };
    }
    var read = await ctx.runInPage(readPlayerInPage, { action: action, args: args, fromMemory: fromMemory, definition: definition }, { world: 'MAIN' });
    return read.refused ? ctx.failure(read.refused, read.code) : read;
  }

  // An empty request list means that the player answers from memory.
  function readHandler(slug, params, action, requests) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: requests,
        maxBytes: 8 * 1024 * 1024,
        execute: function (args, ctx) { return readPlayer(action, !requests.length, args, ctx); }
      },
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
          return fallback(slug, 'spotify-page-read-primitive-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: ORIGIN,
          namespace: 'spotify',
          action: action,
          args: args || {}
        }, ctx.tabId);
      }
    };
  }

  function guarded(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-spotify-playback-mutation');
      }
    };
  }

  var handlers = {
    'spotify.get_album': readHandler('spotify.get_album', ALBUM_PARAMS, 'get_album', [playerScript('web-player'), playerQueries(['getAlbum'])]),
    'spotify.get_artist': readHandler('spotify.get_artist', URI_PARAMS, 'get_artist', [playerScript('web-player'), playerQueries(['queryArtistOverview'])]),
    'spotify.get_available_devices': readHandler('spotify.get_available_devices', EMPTY_PARAMS, 'get_available_devices', []),
    'spotify.get_current_user': readHandler('spotify.get_current_user', EMPTY_PARAMS, 'get_current_user', [playerQueries(['profileAttributes', 'accountAttributes'])]),
    'spotify.get_currently_playing': readHandler('spotify.get_currently_playing', EMPTY_PARAMS, 'get_currently_playing', []),
    'spotify.get_playback_state': readHandler('spotify.get_playback_state', EMPTY_PARAMS, 'get_playback_state', []),
    'spotify.get_playlist': readHandler('spotify.get_playlist', PLAYLIST_PARAMS, 'get_playlist', [playerScript('web-player'), playerQueries(['fetchPlaylist'])]),
    'spotify.get_queue': readHandler('spotify.get_queue', EMPTY_PARAMS, 'get_queue', []),
    'spotify.get_recently_played': readHandler('spotify.get_recently_played', RECENTLY_PLAYED_PARAMS, 'get_recently_played', [
      { method: 'GET', origin: 'https://api.spotify.com', path: '/v1/me/player/recently-played', credentials: 'omit' }]),
    'spotify.get_saved_tracks': readHandler('spotify.get_saved_tracks', SAVED_TRACKS_PARAMS, 'get_saved_tracks', [playerQueries(['fetchLibraryTracks'])]),
    'spotify.search': readHandler('spotify.search', SEARCH_PARAMS, 'search', [playerScript('xpui-routes-search'), playerQueries(['searchDesktop'])]),
    'spotify.add_to_queue': guarded('spotify.add_to_queue', QUEUE_PARAMS, 'unverified-spotify-add-to-queue-mutation'),
    'spotify.pause_playback': guarded('spotify.pause_playback', DEVICE_PARAMS, 'unverified-spotify-pause-playback-mutation'),
    'spotify.seek_to_position': guarded('spotify.seek_to_position', SEEK_PARAMS, 'unverified-spotify-seek-to-position-mutation'),
    'spotify.set_repeat_mode': guarded('spotify.set_repeat_mode', REPEAT_PARAMS, 'unverified-spotify-set-repeat-mode-mutation'),
    'spotify.set_volume': guarded('spotify.set_volume', VOLUME_PARAMS, 'unverified-spotify-set-volume-mutation'),
    'spotify.skip_to_next': guarded('spotify.skip_to_next', DEVICE_PARAMS, 'unverified-spotify-skip-to-next-mutation'),
    'spotify.skip_to_previous': guarded('spotify.skip_to_previous', DEVICE_PARAMS, 'unverified-spotify-skip-to-previous-mutation'),
    'spotify.start_playback': guarded('spotify.start_playback', START_PARAMS, 'unverified-spotify-start-playback-mutation'),
    'spotify.toggle_shuffle': guarded('spotify.toggle_shuffle', SHUFFLE_PARAMS, 'unverified-spotify-toggle-shuffle-mutation'),
    'spotify.transfer_playback': guarded('spotify.transfer_playback', TRANSFER_PARAMS, 'unverified-spotify-transfer-playback-mutation')
  };

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        global.FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: ORIGIN,
          params: handlers[slug].params,
          descriptor: {
            slug: slug,
            service: SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerSpotify = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
