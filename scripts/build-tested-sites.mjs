// Regenerate both product snapshots after changing the reviewed benchmark, site groups or recorded workflows.
import { readFileSync, writeFileSync } from 'node:fs';

const file = (path) => new URL('../' + path, import.meta.url);
const verdicts = JSON.parse(readFileSync(file('mind2web/results/final-review-20261022/per-task-final.json'), 'utf8'));
const groups = {
  'E-Commerce & Shopping': 'amazon.com apple.com backcountry.com bestbuy.com bhphotovideo.com birkenstock.com carmax.com cars.com carvana.com craigslist.org dillards.com ikea.com jcpenney.com kbb.com microcenter.com nvidia.com parkers.co.uk porsche.com raisingcanes.com samsung.com target.com traderjoes.com uniqlo.com us-appliance.com versus.com zara.com',
  'Travel & Booking': 'airbnb.com amtrak.com carnival.com flightaware.com marriott.com new.mta.info qatarairways.com recreation.gov spothero.com tourradar.com united.com us.megabus.com us.trip.com wanderlog.com',
  'Finance & Trading': 'americanexpress.com chase.com coinmarketcap.com finance.yahoo.com nyse.com smartasset.com',
  'Career & Job Search': 'amazon.jobs careers.walmart.com jobs.chronicle.com ohiomeansjobs.ohio.gov ziprecruiter.com',
  'Education': 'arxiv.org berkeley.edu coolmath4kids.com coursera.org dblp.org iclr.cc instructure.com kaggle.com osu.edu phet.colorado.edu stanford.edu ted.com umich.edu',
  'Health': 'americashealthrankings.org babycenter.com doctor.webmd.com drugs.com healthgrades.com healthline.com mayoclinic.org medicare.gov webmd.com',
  'Housing': 'apartments.com compass.com landwatch.com remax.com student.com',
  'Media': '9gag.com bandcamp.com boardgamegeek.com discogs.com disney.com eventbrite.com fandom.com ign.com imdb.com imgur.com leagueoflegends.com rottentomatoes.com soundcloud.com store.steampowered.com stubhub.com ticketmaster.com tumblr.com youtube.com',
  'Sports': 'espn.com foxsports.com nba.com nfl.com redbull.com',
  'Reference': 'accuweather.com akc.org allrecipes.com ca.gov cbp.gov cookpad.com dmv.virginia.gov google.com gov.uk irs.gov justice.gov merriam-webster.com ohio.gov phys.org sec.gov theweathernetwork.com uscis.gov weather.com',
  'Coding Platforms': 'azure.microsoft.com github.com sourceforge.net ycombinator.com',
  'Utilities': '4shared.com adoptapet.com bbb.org fedex.com mega.io petfinder.com publicstorage.com superlawyers.com thumbtack.com ups.com usps.com verizon.com',
  'Email Platforms': '',
};

// The graph and both legends use the same light/dark pair for each group.
const palette = [
  ['#4285f4', '#5b9bf5'], ['#34a853', '#4ec973'], ['#ea4335', '#f07068'],
  ['#fbbc04', '#f5d058'], ['#8b5cf6', '#a78bfa'], ['#06b6d4', '#38d0e8'],
  ['#ec4899', '#f472b6'], ['#f97316', '#fb923c'], ['#14b8a6', '#3dd6c4'],
  ['#a855f7', '#c084fc'], ['#0891b2', '#22b8cf'], ['#d946ef', '#e879f9'], ['#0d9488', '#2dd4bf'],
];
const sites = new Map();
for (const { website, task, reviewed_composite_credit } of verdicts) {
  const host = new URL(website).hostname.replace(/^www\./, '');
  const site = sites.get(host) || { host, passed: 0, attempted: 0, example: '' };
  site.attempted++;
  if (reviewed_composite_credit === 1) {
    site.passed++;
    if (!site.example) site.example = task;
  }
  sites.set(host, site);
}
const recorded = JSON.parse(readFileSync(file('scripts/data/recorded-site-workflows.json'), 'utf8'));
const siteNames = JSON.parse(readFileSync(file('scripts/data/tested-site-names.json'), 'utf8'));
const workflows = {
  readThread: 'Read an existing email conversation.',
  readListing: 'Read a listing.',
  readHotel: 'Read hotel details.',
  readRate: 'Read a room rate.',
  readResults: 'Read search results.',
  readReference: 'Read reference material.',
  inspectForm: 'Inspect form fields.',
  inspectControls: 'Inspect page controls.',
  inspectExample: 'Inspect an interactive example.',
  inspectEditor: 'Read the contents of an editor.',
  readValue: 'Read a calculated result.',
  inspectModel: 'Inspect a 3D model.',
};

for (const group of Object.keys(recorded)) {
  if (!Object.hasOwn(groups, group)) throw new Error('Unknown site category: ' + group);
}

const claimed = new Set();
const recordedHosts = new Set();
const categories = Object.entries(groups).map(([name, domains], index) => {
  const [color, colorDark] = palette[index % palette.length];
  const members = new Map();
  for (const host of domains.split(' ').filter(Boolean)) {
    const site = sites.get(host);
    if (!site?.passed) throw new Error('Missing credited benchmark task for ' + host);
    if (members.has(host)) throw new Error('Duplicate benchmark site: ' + host);
    members.set(host, site);
  }

  for (const record of recorded[name] || []) {
    const { host, exampleKey, subject } = record;
    if (recordedHosts.has(host)) throw new Error('Duplicate recorded site: ' + host);
    recordedHosts.add(host);
    if (!Object.hasOwn(workflows, exampleKey)) throw new Error('Unknown workflow for ' + host);
    // A reviewed benchmark result takes precedence when both sources cover a site.
    const benchmark = sites.get(host);
    const session = { host, exampleKey, subject, example: workflows[exampleKey] };
    members.set(host, benchmark?.passed ? benchmark : session);
  }

  const groupSites = [];
  for (const [host, site] of members) {
    if (claimed.has(host)) throw new Error('Site in multiple categories: ' + host);
    claimed.add(host);
    groupSites.push({ host, displayName: siteNames[host], ...site });
  }
  return { name, color, colorDark, sites: groupSites.sort((a, b) => a.host.localeCompare(b.host, 'en')) };
});
for (const site of sites.values()) {
  if (site.passed && !claimed.has(site.host)) throw new Error('Assign a category to ' + site.host);
}
for (const host of Object.keys(siteNames)) {
  if (!claimed.has(host)) throw new Error('Display name for an unknown site: ' + host);
}

const snapshot = JSON.stringify(categories, null, 2) + '\n';
const outputs = [
  ['showcase/js/tested-sites.json', snapshot],
  ['extension/lib/visualization/fsb-knowledge-data.js', '// Generated by scripts/build-tested-sites.mjs\nwindow.FSB_TESTED_SITES = ' + JSON.stringify(categories) + ';\n'],
];
for (const [path, content] of outputs) {
  if (process.argv.includes('--check')) {
    if (readFileSync(file(path), 'utf8') !== content) throw new Error('Regenerate ' + path);
  } else {
    writeFileSync(file(path), content);
  }
}
