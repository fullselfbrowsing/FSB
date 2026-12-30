'use strict';

// East of UTC, a date that is parsed as local time falls on the previous day.
process.env.TZ = 'Asia/Kolkata';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const TWEET = 'x.get_tweet';
const PROFILE = 'x.get_user_profile';
const id = '1700000000000000001';
const postUrl = 'https://x.com/ada_fixture/status/' + id;
const mark = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// The reply of https://publish.x.com/oembed for a post.
function embed(text, overrides) {
  return { url: postUrl, author_name: 'Ada "Fixture"', author_url: 'https://x.com/ada_fixture',
    html: '<blockquote class="twitter-tweet" data-lang="en" data-dnt="true"><p lang="en" dir="ltr">' + text + '</p>&mdash; Ada &quot;Fixture&quot; (@ada_fixture) '
      + '<a href="' + postUrl + '?ref_src=twsrc%5Etfw">September 8, 2023</a></blockquote>\n\n',
    width: 550, height: null, type: 'rich', cache_age: '3153600000', provider_name: 'X', provider_url: 'https://x.com', version: '1.0', ...overrides };
}

function tweetPage(reply) {
  return createBoundReadPage({ app: 'x', url: 'https://x.com/home', cookies: 'ct0=fixture-csrf-token', secrets: ['fixture-csrf-token'],
    respond: () => reply });
}

// The head tags and the page header that the X web client renders for a loaded profile.
function profileHtml({ screenName = 'Ada_Fixture', name = 'Ada Fixture', bio = 'Counts things & "engines"', badge = 'premium', avatar = true, heading = true,
  counts = [['verified_followers', '7.1M', 'Followers'], ['following', '1,234', 'Following']], wrapper = 'div' } = {}) {
  const title = name + ' (@' + screenName + ') on X';
  const description = bio || '12 followers \u00b7 3 following. Joined May 2020. See the latest conversations with @' + screenName;
  const tags = [
    ['property', 'og:type', 'profile'], ['property', 'og:url', 'https://x.com/' + screenName], ['property', 'og:title', title],
    ['name', 'author', name], ['property', 'profile:username', screenName],
    ['name', 'twitter:description', (bio ?? title).slice(0, 197)], ['name', 'twitter:image', 'https://pbs.twimg.com/profile_banners/1/2'],
    ['name', 'description', description], ['property', 'og:description', description],
    ['property', 'og:image', avatar ? 'https://pbs.twimg.com/profile_images/1/ada_400x400.jpg' : 'https://abs.twimg.com/x-logo.png'],
    ...(avatar ? [['property', 'og:image:alt', name]] : [])
  ];
  return '<title>' + mark(name) + ' (@' + screenName + ') / X</title>'
    + tags.map(([kind, key, value]) => '<meta ' + kind + '="' + key + '" content="' + mark(value) + '">').join('')
    + '<svg><symbol id="icon-verified-premium-color"></symbol></svg>'
    + '<h1>Home</h1>' + (heading ? '<div><span><h1>' + mark(name) + '</h1>' + (badge ? '<svg><use href="#icon-verified-' + badge + '-color"></use></svg>' : '')
      + '</span><span>@' + screenName + '</span></div>' : '')
    + '<a href="/Grace_Fixture/following"><div><span>5</span> <span>Following</span></div></a><a href="/Grace_Fixture/verified_followers"><div><span>6</span> <span>Followers</span></div></a>'
    + counts.map(([path, count, label]) => '<a href="/' + screenName + '/' + path + '"><' + wrapper + '><span>' + count + '</span> <span>' + label + '</span></' + wrapper + '></a>').join('')
    + '<article><span>Someone else</span><svg><use href="#icon-verified-business-color"></use></svg></article>';
}

async function readProfile(html, screenName = 'ada_fixture', url = 'https://x.com/Ada_Fixture') {
  const { result, requests } = await createBoundReadPage({ app: 'x', url, html }).invoke(PROFILE, { screen_name: screenName });
  assert.deepEqual(requests, []);
  return result;
}

test('a post comes from the anonymous oEmbed API', async () => {
  const page = tweetPage({ json: embed('First &amp; second<br><br><a href="https://x.com/hashtag/fixture">#fixture</a> <a href="https://t.co/a">pic.twitter.com/a</a>') });
  const { result, requests } = await page.checkGuards(TWEET, { tweet_id: id });
  assert.deepEqual(result.data, { tweet: { id, text: 'First & second\n\n#fixture pic.twitter.com/a', text_may_be_truncated: false, url: postUrl,
    created_at: '2023-09-08T04:15:59.129Z', author: { name: 'Ada "Fixture"', screen_name: 'ada_fixture' } } });
  assert.equal(requests.length, 1);
  const { url, ...sent } = requests[0];
  assert.equal(url, 'https://publish.x.com/oembed?url=https%3A%2F%2Fx.com%2Fi%2Fstatus%2F' + id + '&omit_script=true&dnt=true&lang=en');
  assert.deepEqual(sent, { source: 'page', method: 'GET', headers: { Accept: 'application/json' }, body: null, credentials: 'omit', mode: 'cors', redirect: 'manual' });
});

test('the time of a post comes from its ID only when the ID holds it', async () => {
  for (const [tweetId, day, expected] of [
    ['1585841080431321088', 'October 28, 2022', '2022-10-28T03:49:11.734Z'],
    [id, 'September 9, 2023', '2023-09-09'],
    ['20', 'March 21, 2006', '2006-03-21'],
    // A sequential ID from the day the Snowflake clock starts. Decoded, it would give 01:43:01 on that same day.
    ['29700859247', 'November 4, 2010', '2010-11-04'],
    // Sequential IDs never had 12 digits, so this is the shortest ID that surely holds its time.
    ['100000000000', 'November 4, 2010', '2010-11-04T01:43:18.498Z']
  ]) {
    const reply = JSON.parse(JSON.stringify(embed('Text')).split(id).join(tweetId).replace('September 8, 2023', day));
    const { result } = await tweetPage({ json: reply }).invoke(TWEET, { tweet_id: tweetId });
    assert.equal(result.data.tweet.created_at, expected);
  }
});

test('a post that X has cut says so', async () => {
  for (const text of ['A long story\u2026', 'A long story\u2026<a href="https://t.co/a">pic.twitter.com/a</a>', 'A long story\u2026 <a href="https://t.co/b">https://t.co/b</a>']) {
    const { result } = await tweetPage({ json: embed(text) }).invoke(TWEET, { tweet_id: id });
    assert.equal(result.data.tweet.text_may_be_truncated, true, text);
  }
});

test('a missing post, another post and a malformed reply are refused', async () => {
  const other = postUrl.replace(/\d+$/, '1700000000000000002');
  for (const [reply, reason] of [
    [{ status: 404, text: '<html>X / ?</html>' }, 'x-tweet-not-public'],
    [{ status: 410 }, 'x-tweet-not-public'],
    [{ json: embed('Text', { url: other }) }, 'x-tweet-response-mismatch'],
    [{ json: JSON.parse(JSON.stringify(embed('Text')).split(id).join('1700000000000000002')) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { url: 'https://x.com/ada_fixture' }) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { url: 'https://elsewhere.example/ada_fixture/status/' + id }) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { author_url: 'https://x.com/someone_else' }) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { author_name: undefined }) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { html: undefined }) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { html: '<blockquote><a href="' + postUrl + '">September 8, 2023</a></blockquote>' }) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { html: '<p>Text</p>' }) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { html: embed('Text').html.split(postUrl).join(other) }) }, 'x-tweet-response-mismatch'],
    [{ json: embed('Text', { html: embed('Text').html.replace('September 8, 2023', 'a while ago') }) }, 'x-tweet-response-mismatch'],
    [{ json: { errors: [{ message: 'fixture' }] } }, 'x-tweet-response-mismatch'],
    [{ text: 'null' }, 'x-tweet-response-mismatch']
  ]) {
    const { result } = await tweetPage(reply).invoke(TWEET, { tweet_id: id });
    assert.deepEqual([result.success, result.code, result.reason], [false, 'RECIPE_DOM_FALLBACK_PENDING', reason], JSON.stringify(reply));
  }
  const limited = await tweetPage({ status: 429, headers: { 'Retry-After': '30' } }).invoke(TWEET, { tweet_id: id });
  assert.deepEqual([limited.result.code, limited.result.retryAfterMs], ['RECIPE_RATE_LIMITED', 30000]);
});

test('an invalid argument sends nothing', async () => {
  for (const tweet_id of ['', '0', '12a', ' 12', '12/../13', '1'.repeat(21), postUrl]) {
    const { result, requests } = await tweetPage({ json: embed('Text') }).invoke(TWEET, { tweet_id });
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', tweet_id);
    assert.deepEqual(requests, []);
  }
  for (const screenName of ['', '@', 'a b', 'ada/status/1', 'a'.repeat(21)]) {
    assert.equal((await readProfile(profileHtml(), screenName)).code, 'RECIPE_SCHEMA_INVALID', screenName);
  }
});

test('an open profile is read without a request', async () => {
  const page = createBoundReadPage({ app: 'x', url: 'https://x.com/Ada_Fixture/media', html: profileHtml() });
  const { result, requests } = await page.checkGuards(PROFILE, { screen_name: '@ada_fixture' });
  assert.deepEqual(requests, []);
  assert.deepEqual(result.data, { user: { screen_name: 'Ada_Fixture', name: 'Ada Fixture', description: 'Counts things & "engines"', url: 'https://x.com/Ada_Fixture',
    avatar_url: 'https://pbs.twimg.com/profile_images/1/ada_400x400.jpg', verified: true, followers_count: '7.1M', following_count: '1,234' } });
});

test('the badge, the bio and the image are the ones of the profile', async () => {
  assert.equal((await readProfile(profileHtml(), 'ADA_fixture')).data.user.screen_name, 'Ada_Fixture');
  const user = async options => (await readProfile(profileHtml(options))).data.user;
  for (const badge of ['business', 'government']) assert.equal((await user({ badge })).verified, true, badge);
  assert.equal((await user({ badge: '' })).verified, false, 'A badge elsewhere on the page belongs to someone else');
  assert.equal('verified' in await user({ heading: false }), false, 'Without the page header the badge is unknown');
  const long = 'word '.repeat(60).trim();
  assert.equal((await user({ bio: long })).description, long);
  // X fills the description with a summary when the bio is empty or absent.
  for (const bio of ['', null]) assert.equal((await user({ bio })).description, '');
  assert.equal((await user({ avatar: false })).avatar_url, '');
});

test('the counts are the ones the profile header shows', async () => {
  const counts = async options => {
    const { followers_count: followers, following_count: following } = (await readProfile(profileHtml(options))).data.user;
    return [followers, following];
  };
  assert.deepEqual(await counts({ wrapper: 'span' }), ['7.1M', '1,234']);
  assert.deepEqual(await counts({ counts: [['verified_followers', '0', 'Followers']] }), ['0', undefined]);
  assert.deepEqual(await counts({ counts: [] }), [undefined, undefined], 'Counts of another account on the page do not belong to the profile');
});

test('a profile that is not shown is refused', async () => {
  const shell = '<title>X</title><meta property="og:title" content="X"><meta property="og:image" content="https://abs.twimg.com/x-logo.png">';
  const other = profileHtml({ screenName: 'Grace_Fixture', name: 'Grace Fixture' });
  for (const [html, url, reason] of [
    [shell, 'https://x.com/home', 'x-profile-not-open'],
    [other, 'https://x.com/Grace_Fixture', 'x-profile-not-open'],
    // Loading, missing and suspended profiles have the address but no username tag.
    [shell, 'https://x.com/ada_fixture', 'x-profile-not-available'],
    [other, 'https://x.com/ada_fixture', 'x-profile-not-available'],
    [profileHtml().replace(/<meta name="author"[^>]*>/, ''), 'https://x.com/ada_fixture', 'x-profile-not-available']
  ]) {
    const result = await readProfile(html, 'ada_fixture', url);
    assert.deepEqual([result.success, result.code, result.reason, result.data], [false, 'RECIPE_DOM_FALLBACK_PENDING', reason, undefined]);
  }
});
