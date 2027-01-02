'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.google.com';
const view = origin + '/maps/search/tea/@48.25,2.75,14.6z/data=!3m1!4b1?entry=fixture-url-token';

// The inline start script of a Maps page: route options, then the camera as [altitude, longitude, latitude], tilt, size and field of view.
const options = (selectors = 'authuser=0&hl=en&gl=us') => 'window.APP_OPTIONS=[null,"20260101.0",null,["'
  + ('/search?tbm=map&' + selectors).replace(/=/g, '\\u003d').replace(/&/g, '\\u0026') + '","/s?tbm\\u003dmap"]];';
const camera = (position, tilt, fieldOfView) => 'window.APP_INITIALIZATION_STATE=['
  + JSON.stringify([position, tilt, [1024, 768], fieldOfView]) + ',[[["m",[15,1,2]]]]];';
const start = camera([150000, -3.5, 40.25], [0, 0, 0], 13.1);
const session = 'window.WIZ_global_data={"SNlM0e":"fixture-page-token"};';

// One result as Maps sends it: a sparse array inside a sparse row.
function result(fields = {}) {
  const place = [];
  const entries = { 2: ['12 Fixture St', 'Testville 10115'], 4: [null, null, null, ['https://search.google.com/x', '77 reviews'], null, null, null, 4.8, 77],
    9: [null, null, 48.251, 2.752], 10: '0x1a2b:0x3c4d', 11: 'Fixture Tea', 13: ['Tea house', 'Cafe'],
    203: [[], [null, null, null, null, ['Closed \u00b7 Opens 9\u202fAM Mon', []]]], ...fields };
  for (const [index, value] of Object.entries(entries)) place[index] = value;
  const row = [];
  row[14] = place;
  return row;
}
const header = name => [null, null, null, null, null, null, null, null, 'fixture-event', 'fixture-ved', name && [name, 0]];
const empty = [...header(null), null, ['fixture-ved', '/search?q=tea'], null, null, null, null, null, []];
const route = header(null);
route[4] = [[['Fixture Road', '0x1a2b:0x3c4d', [null, null, 48.25, 2.75]]]];
const reply = rows => ({ text: ")]}'\n" + JSON.stringify([['tea', rows], [[5000, 2.75, 48.25]]]), headers: { 'Content-Type': 'application/json' } });
const place = { name: 'Fixture Tea', place_id: '0x1a2b:0x3c4d', address: '12 Fixture St, Testville 10115', rating: 4.8, review_count: 77,
  type: 'Tea house', lat: 48.251, lng: 2.752, open_now: 'Closed', price_level: '' };

const maps = (scripts = [options() + start + session], respond = () => reply([header('tea'), result()])) => createBoundReadPage({
  app: 'gmaps', url: view, scripts, respond, isolatedGlobals: { innerHeight: 900 }, secrets: ['fixture-url-token', 'fixture-page-token']
});

async function refuses(page, slug, args, code, reason, overrides) {
  const { result: refused, requests } = await page.invoke(slug, args, overrides);
  assert.deepEqual([refused.success, refused.code, refused.reason, refused.data, requests.length], [false, code, reason, undefined, 0]);
}

test('Google Maps views come from the map on screen', async () => {
  const page = maps();
  // 900 pixels show 50 km of ground at zoom 10.9. The start state's altitude is zoom 11.4.
  const satellite = origin + '/maps/place/Tea/@48.25,2.75,50000m/data=!3m1!1e3';
  const street = origin + '/maps/@-33.87,-70.65,3a,75y,90h,90t/data=!3m6!1e1';
  const cases = [
    ['navigate_to_search', { query: 'tea & cake/bar' }, view, '/maps/search/tea%20%26%20cake%2Fbar/@48.25,2.75,14z'],
    ['navigate_to_search', { query: 'tea', lat: -1.5, lng: 0, zoom: 9 }, view, '/maps/search/tea/@-1.5,0,9z'],
    ['navigate_to_search', { query: 'tea', lat: 48.5 }, view, '/maps/search/tea/@48.5,2.75,14z'],
    ['navigate_to_search', { query: 'tea' }, satellite, '/maps/search/tea/@48.25,2.75,10z'],
    ['navigate_to_search', { query: 'tea' }, origin + '/maps', '/maps/search/tea/@40.25,-3.5,11z'],
    ['search_nearby', { category: 'ATMs' }, view, '/maps/search/ATMs%20nearby/@48.25,2.75,14z'],
    ['search_nearby', { category: 'ATMs', zoom: 18 }, street, '/maps/search/ATMs%20nearby/@-33.87,-70.65,18z'],
    ['toggle_layer', { layer: 'traffic' }, view, '/maps/@48.25,2.75,14.6z/data=!5m1!1e1'],
    ['toggle_layer', { layer: 'transit' }, satellite, '/maps/@48.25,2.75,10.9z/data=!5m1!1e2'],
    ['toggle_layer', { layer: 'transit' }, origin + '/maps/@48.25,2.75,9m/data=!3m1!1e3', '/maps/@48.25,2.75,21z/data=!5m1!1e2'],
    ['toggle_layer', { layer: 'transit' }, origin + '/maps/@0,2.75,99000000m/data=!3m1!1e3', '/maps/@0,2.75,1z/data=!5m1!1e2'],
    ['toggle_layer', { layer: 'bicycling' }, view, '/maps/@48.25,2.75,14.6z/data=!5m1!1e3'],
    ['toggle_layer', { layer: 'terrain' }, origin + '/maps/place/Tea', '/maps/@40.25,-3.5,11.4z/data=!5m1!1e4'],
    ['zoom_map', { zoom: 5 }, view, '/maps/@48.25,2.75,5z']
  ];
  for (const [action, args, tabUrl, path] of cases) {
    const { result: moved, requests } = await page.invoke('gmaps.' + action, args, { tabUrl });
    assert.deepEqual([moved.data, requests], [{ url: origin + path, success: true, navigated: false }, []], action + ' ' + tabUrl);
  }
  for (const [args, tabUrl, shared] of [
    [{}, view, { url: origin + '/maps/@48.25,2.75,14z', lat: 48.25, lng: 2.75, zoom: 14 }],
    [{ lat: 0, lng: 0, zoom: 3 }, view, { url: origin + '/maps/@0,0,3z', lat: 0, lng: 0, zoom: 3 }],
    [{}, satellite, { url: origin + '/maps/@48.25,2.75,10z', lat: 48.25, lng: 2.75, zoom: 10 }],
    [{ lng: 0 }, view, { url: origin + '/maps/@48.25,0,14z', lat: 48.25, lng: 0, zoom: 14 }],
    [{}, street, { url: origin + '/maps/@-33.87,-70.65,15z', lat: -33.87, lng: -70.65, zoom: 15 }],
    [{}, origin + '/maps/dir/Home/Work?entry=fixture-url-token', { url: origin + '/maps/@40.25,-3.5,11z', lat: 40.25, lng: -3.5, zoom: 11 }]
  ]) {
    assert.deepEqual((await page.invoke('gmaps.share_location', args, { tabUrl })).result.data, shared);
  }
  // The start state of a 50 km satellite view and of Street View, which has a wide camera on the ground and no zoom level.
  for (const [state, zoom] of [[camera([217732.69, 2.29, 48.85], null, 13.1), 10.6], [camera([0, 2.29, 48.85], [null, 90], 90), 15]]) {
    const { result: opened } = await maps([options() + state]).invoke('gmaps.toggle_layer', { layer: 'traffic' }, { tabUrl: origin + '/maps/@' });
    assert.equal(opened.data.url, origin + '/maps/@48.85,2.29,' + zoom + 'z/data=!5m1!1e1');
  }
  for (const [action, args] of [['navigate_to_search', { query: 'tea' }], ['search_nearby', { category: 'ATMs' }],
    ['share_location', {}], ['toggle_layer', { layer: 'traffic' }], ['zoom_map', { zoom: 5 }]]) {
    await page.checkGuards('gmaps.' + action, args);
  }
});

test('Google Maps views refuse a page without a map and an impossible place', async () => {
  const page = maps();
  const blank = maps([options() + session]);
  const reads = [['navigate_to_search', { query: 'tea' }], ['search_nearby', { category: 'ATMs' }], ['search_places', { query: 'tea' }],
    ['share_location', {}], ['toggle_layer', { layer: 'traffic' }], ['zoom_map', { zoom: 5 }]];
  for (const [action, args] of reads) {
    for (const path of ['/search?q=/maps/@48.25,2.75,14z', '/mapsfixture/@48.25,2.75,14z']) {
      await refuses(page, 'gmaps.' + action, args, 'RECIPE_DOM_FALLBACK_PENDING', 'gmaps-page-required', { tabUrl: origin + path });
    }
  }
  // The page address can hold session values, so a missing centre never falls back to it.
  const noCenter = { tabUrl: origin + '/maps/contrib/1?entry=fixture-url-token' };
  for (const [action, args] of [...reads.slice(2), ['navigate_to_search', { query: 'tea', lat: 48 }], ['search_places', { query: 'tea', lng: 2 }]]) {
    await refuses(blank, 'gmaps.' + action, args, 'RECIPE_DOM_FALLBACK_PENDING', 'gmaps-map-center-unavailable', noCenter);
  }
  const plain = await blank.invoke('gmaps.search_nearby', { category: 'ATMs' }, noCenter);
  assert.equal(plain.result.data.url, origin + '/maps/search/ATMs%20nearby');
  for (const [action, args] of [['navigate_to_search', { query: ' ' }], ['search_nearby', { category: '\t' }], ['search_places', { query: ' ' }],
    ['search_places', { query: 'tea', radius: 0 }], ['search_places', { query: 'tea', lat: 91, lng: 0 }],
    ['navigate_to_search', { query: 'tea', lat: 0, lng: -181 }], ['share_location', { lat: -90.5 }]]) {
    await refuses(page, 'gmaps.' + action, args, 'RECIPE_SCHEMA_INVALID', 'invalid-gmaps-arguments');
  }
});

test('Google Maps search sends the page\'s own route and returns the places it names', async () => {
  const slug = 'gmaps.search_places';
  const page = maps();
  const { result: found, requests } = await page.checkGuards(slug, { query: 'tea & cake' });
  assert.deepEqual(found.data, { places: [place], query: 'tea & cake', may_have_more: false });
  assert.equal(requests.length, 1);
  const [request] = requests;
  const url = new URL(request.url);
  assert.deepEqual([request.source, request.method, request.body, request.credentials, request.mode, request.redirect, url.origin + url.pathname],
    ['page', 'GET', null, 'include', 'same-origin', 'manual', origin + '/search']);
  const fields = '!10b1!12m22!1m3!18b1!30b1!34e1!2m3!5m1!6e2!20e3!4b0!10b1!12b1!13b1!16b1!17m1!3e1!20m3!5e2!6b1!14b1!46m1!1b0!96b1!19m4!2m3!1i360!2i120!4i8';
  const pb = (altitude, lng, lat, limit) => '!4m12!1m3!1d' + altitude + '!2d' + lng + '!3d' + lat
    + '!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!7i' + limit + '!8i0' + fields;
  assert.deepEqual([...url.searchParams], [['tbm', 'map'], ['authuser', '0'], ['hl', 'en'], ['gl', 'us'], ['q', 'tea & cake'], ['pb', pb(43547, 2.75, 48.25, 10)]]);

  // One coordinate from the caller, the other from the map.
  for (const [given, lng, lat] of [[{ lat: -1.5 }, 2.75, -1.5], [{ lng: 0 }, 0, 48.25]]) {
    const { requests: [sent] } = await page.invoke(slug, { query: 'tea', ...given });
    assert.equal(new URL(sent.url).searchParams.get('pb'), pb(43547, lng, lat, 10));
  }

  // Another account, with the selectors exactly as the page wrote them.
  const second = await maps([options('authuser=1&hl=de&gl=us&authuser=1') + start])
    .invoke(slug, { query: 'tea', lat: -1.5, lng: 0, radius: 1000, max_results: 1 });
  assert.deepEqual([...new URL(second.requests[0].url).searchParams],
    [['tbm', 'map'], ['authuser', '1'], ['hl', 'de'], ['gl', 'us'], ['authuser', '1'], ['q', 'tea'], ['pb', pb(8709, 0, -1.5, 1)]]);
  assert.equal(second.result.data.may_have_more, true);

  const bare = { ...place, place_id: '', address: '', rating: 0, review_count: 0, type: '', lat: 0, lng: 0, open_now: '' };
  const sparse = { 10: null, 2: null, 4: null, 9: null, 13: null, 203: null };
  for (const [rows, places, full = places.length === 2] of [
    [[result()], [place]],
    [[empty], []],
    [[header('tea'), result(sparse), [null, 'divider'], result({ 10: null, 11: 'Open Tea', 203: [[], [null, null, null, null, ['Open 24 hours']]] })],
      [bare, { ...place, name: 'Open Tea', place_id: '', open_now: 'Open 24 hours' }]],
    [[header('tea'), result(), result({ 10: '0x1:0x2', 11: 'Second' }), result({ 10: '0x1:0x3', 11: 'Third' })],
      [place, { ...place, name: 'Second', place_id: '0x1:0x2' }]],
    [[header('tea'), result(), result()], [place], true]
  ]) {
    const { result: read } = await page.invoke(slug, { query: 'tea', max_results: 2 }, { respond: () => reply(rows) });
    assert.deepEqual(read.data, { places, query: 'tea', may_have_more: full });
  }

  const listing = JSON.stringify([['tea', [header('tea'), result()]]]);
  for (const fixture of [reply([header('tea')]), reply([header(null), result({ 11: null })]),
    reply([[...header(null), null, null, null, []]]), reply([route]), reply(['unknown']), reply([['unknown']]), reply([]), reply(null),
    { json: { error: 'fixture' } }, { text: ")]}'\n[]" }, { text: ")]}'\n" + listing.slice(0, -1) }]) {
    const { result: failed } = await page.invoke(slug, { query: 'tea' }, { respond: () => fixture });
    assert.deepEqual([failed.success, failed.code, failed.data], [false, 'RECIPE_DOM_FALLBACK_PENDING', undefined], JSON.stringify(fixture));
  }
  // What Google serves a signed-out visitor for an address with authuser=1.
  await refuses(maps([options('authuser=0&hl=en&gl=us&authuser=1') + start]), slug, { query: 'tea' }, 'RECIPE_DOM_FALLBACK_PENDING', 'gmaps-account-ambiguous');
  await refuses(maps([start]), slug, { query: 'tea' }, 'RECIPE_DOM_FALLBACK_PENDING', 'gmaps-search-route-missing');
  await refuses(maps([options('tbm=isch') + start]), slug, { query: 'tea' }, 'RECIPE_SCHEMA_INVALID', 'unreviewed-request');
});
