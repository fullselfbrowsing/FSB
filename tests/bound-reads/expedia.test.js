'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');
const cruiseDescriptor = require('../../catalog/descriptors/opentabs__expedia__search_cruises.json');

const origin = 'https://www.expedia.com';
const page = createBoundReadPage({ app: 'expedia', url: origin + '/', cookies: 'session=fixture-session', secrets: ['fixture-session'],
  respond: () => assert.fail('Expedia must not receive a request') });

const flight = { origin: 'SEA', destination: 'SFO', departure_date: '2022-12-27', adults: 2 };
const car = { pickup_location: 'sea', pickup_date: '2022-11-01', dropoff_date: '2022-11-05', pickup_time: '11:00', dropoff_time: '11:00' };
const trip = { origin: 'seattle', destination: 'dallas', departure_date: '2023-12-01', return_date: '2023-12-05' };
const hotel = { hotel_name: 'Fixture Inn & Spa', check_in_date: '2026-04-16', check_out_date: '2026-04-19' };

// [action, arguments, link, a published or recorded Expedia link for the same search]
const links = [
  ['search_flights', { ...flight, return_date: '2023-01-01' },
    '/go/flight/search/roundtrip/2022-12-27/2023-01-01?FromAirport=SEA&ToAirport=SFO&NumAdult=2',
    '/go/flight/search/Roundtrip/2022-12-27/2023-01-01?load=1&FromAirport=SEA&ToAirport=SFO&FromTime=362&ToTime=362&NumAdult=2'],
  ['search_flights', flight,
    '/go/flight/search/oneway/2022-12-27/2022-12-27?FromAirport=SEA&ToAirport=SFO&NumAdult=2',
    '/go/flight/search/oneway/2022-12-27/2022-12-27?load=1&FromAirport=SEA&ToAirport=SFO&FromTime=362&NumAdult=2&NumChild=2&Child1Age=1&Child2Age=8&InfantInSeat=1'],
  ['search_flights', { origin: 'San Francisco, CA', destination: 'JFK', departure_date: '2027-03-09', cabin_class: 'coach' },
    '/go/flight/search/oneway/2027-03-09/2027-03-09?FromAirport=San%20Francisco%2C%20CA&ToAirport=JFK&NumAdult=1&Class=3'],
  ['search_flights', { ...flight, cabin_class: 'business' },
    '/go/flight/search/oneway/2022-12-27/2022-12-27?FromAirport=SEA&ToAirport=SFO&NumAdult=2&Class=2'],
  ['search_flights', { ...flight, cabin_class: 'first' },
    '/go/flight/search/oneway/2022-12-27/2022-12-27?FromAirport=SEA&ToAirport=SFO&NumAdult=2&Class=1'],
  ['search_flights', { origin: 'LAX', destination: 'LHR', departure_date: '2026-04-06', return_date: '2026-11-23', adults: 2, cabin_class: 'premium-economy' },
    '/Flights-Search?trip=roundtrip&leg1=' + encodeURIComponent('from:LAX,to:LHR,departure:4/6/2026TANYT')
      + '&leg2=' + encodeURIComponent('from:LHR,to:LAX,departure:11/23/2026TANYT')
      + '&options=cabinclass%3Apremium_economy&passengers=adults%3A2%2Cinfantinlap%3AN&mode=search'],
  ['search_flights', { ...flight, cabin_class: 'premium-economy' },
    '/Flights-Search?trip=oneway&leg1=' + encodeURIComponent('from:SEA,to:SFO,departure:12/27/2022TANYT')
      + '&options=cabinclass%3Apremium_economy&passengers=adults%3A2%2Cinfantinlap%3AN&mode=search'],
  ['search_car_rentals', car,
    '/go/car/search/Airport/2022-11-01/2022-11-05?PickUpLoc=sea&DiffDropLoc=0&PickUpTime=11AM&DropTime=11AM',
    '/go/car/search/Airport/2022-11-01/2022-11-05?PickUpLoc=sea&DiffDropLoc=0&PickUpTime=11AM&DropTime=11AM&Class=NoPreference'],
  ['search_car_rentals', { ...car, pickup_location: 'seattle' },
    '/go/car/search/Place/2022-11-01/2022-11-05?PickUpLoc=seattle&Distance=10&PickUpTime=11AM&DropTime=11AM',
    '/go/car/search/Place/2022-11-01/2022-11-05?PickUpLoc=seattle&Distance=10&PickUpTime=11AM&DropTime=11AM&Class=NoPreference'],
  ['search_car_rentals', { pickup_location: 'Rio', pickup_date: '2027-05-01', dropoff_date: '2027-05-02' },
    '/go/car/search/Place/2027-05-01/2027-05-02?PickUpLoc=Rio&Distance=10&PickUpTime=10AM&DropTime=10AM'],
  ['search_car_rentals', { ...car, dropoff_date: car.pickup_date, pickup_time: '9:30' },
    '/go/car/search/Airport/2022-11-01/2022-11-01?PickUpLoc=sea&DiffDropLoc=0&PickUpTime=0930AM&DropTime=11AM'],
  ['search_packages', trip,
    '/go/package/search/FlightHotel/2023-12-01/2023-12-05?FromAirport=seattle&Destination=dallas&NumRoom=1&NumAdult=2',
    '/go/package/search/FlightHotel/2023-12-01/2023-12-05?FromAirport=seattle&Destination=dallas&FromTime=8AM&ToTime=3PM&NumRoom=1&NumAdult=2'],
  ['search_packages', { ...trip, adults: 3 },
    '/go/package/search/FlightHotel/2023-12-01/2023-12-05?FromAirport=seattle&Destination=dallas&NumRoom=1&NumAdult=3'],
  ['search_activities', { destination: 'NYC', start_date: '2022-12-21', end_date: '2022-12-24' },
    '/go/activity/search?location=NYC&startDate=2022-12-21&endDate=2022-12-24',
    '/go/activity/search?location=NYC&startDate=2022-12-21&endDate=2022-12-24'],
  ['search_activities', { destination: 'Toronto', region_id: '178314', start_date: '2023-06-14', end_date: '2023-06-15' },
    '/things-to-do/search?location=Toronto&rid=178314&startDate=2023-06-14&endDate=2023-06-15',
    '/things-to-do/search?location=Toronto&rid=178314&startDate=2023-06-14&endDate=2023-06-15&d1=2023-06-14&d2=2023-06-15'],
  ['search_activities', { destination: 'Paris', start_date: '2027-05-01' }, '/go/activity/search?location=Paris&startDate=2027-05-01'],
  ['navigate_to_hotel', hotel,
    '/Hotel-Search?destination=Fixture%20Inn%20%26%20Spa&startDate=2026-04-16&endDate=2026-04-19&rooms=1&adults=2',
    '/Hotel-Search?destination=Fixture+Inn+%26+Spa&flexibility=0_DAY&d1=2026-04-16&startDate=2026-04-16&d2=2026-04-19&endDate=2026-04-19&adults=2&rooms=1&sort=RECOMMENDED'],
  ['navigate_to_hotel', { hotel_name: 'Fixture Inn', region_id: '2621', adults: 3 },
    '/Hotel-Search?destination=Fixture%20Inn&regionId=2621&hotelName=Fixture%20Inn&rooms=1&adults=3'],
  ['search_cruises', {}, '/swift/cruise?siid=1207601', '/swift/cruise?siid=1207601'],
  ['search_cruises', { destination: 'Alaska' }, '/swift/cruise?siid=1207601&destinations=1',
    '/swift/cruise?destinations=1&siid=1207601&referrer=fixture'],
  ['search_cruises', { destination: 'the Caribbean', departure_month: '2026-12' },
    '/swift/cruise?siid=1207601&destinations=9&startdate=12-01-2026&enddate=12-31-2026',
    '/swift/cruise?siid=1207601&referrer=fixture&destinations=9&startdate=12-01-2026&enddate=12-31-2026&maxduration=9&minduration=3'],
  ['search_cruises', { departure_month: '2028-02' }, '/swift/cruise?siid=1207601&startdate=02-01-2028&enddate=02-29-2028'],
  ['search_cruises', { destination: 'Bahamas and Caribbean' }, '/swift/cruise?siid=1207601&destinations=7%2C9',
    '/swift/cruise?siid=1207601&referrer=fixture&lang=1&destinations=7,9&destinationtype=All'],
  ['search_cruises', { destination: 'Alaska, Hawaii, and Mexico' }, '/swift/cruise?siid=1207601&destinations=1%2C21%2C24'],
  ['search_cruises', { destination: 'Alaska,' }, '/swift/cruise?siid=1207601&destinations=1']
];

// The heading of each Expedia cruise destination page and the region number in its "View all sailings" link.
const cruiseRegions = { Alaska: 1, Africa: 2, Bahamas: 7, Bermuda: 8, Caribbean: 9, Europe: 15, Asia: 19, Hawaii: 21, Mexico: 24,
  'Canada / New England': 26, 'Australia / New Zealand': 29, 'Middle East': 31, 'South America': 32, 'Central America': 42,
  'South Pacific': 44, 'Panama Canal': 49, Galapagos: 60, 'Arctic / Antarctic': 65, Antarctica: 65 };

test('each read returns the link of its search and sends nothing', async () => {
  const guarded = new Set();
  for (const [action, args, link, recorded] of links) {
    const slug = 'expedia.' + action;
    const { result, requests } = await (guarded.has(slug) ? page.invoke(slug, args) : page.checkGuards(slug, args));
    guarded.add(slug);
    assert.deepEqual(result, { success: true, status: 200, data: { search_url: origin + link, navigated: false }, tier: 'T1b' });
    assert.deepEqual(requests, []);
    if (!recorded) continue;
    const [built, known] = [new URL(result.data.search_url), new URL(recorded, origin)];
    assert.equal(built.pathname.toLowerCase(), known.pathname.toLowerCase());
    for (const [name, value] of built.searchParams) assert.equal(known.searchParams.get(name), value, name);
  }
  assert.equal(guarded.size, 6);
});

test('a cruise destination becomes the region number that Expedia uses for it', async () => {
  for (const [destination, region] of Object.entries(cruiseRegions)) {
    const { result } = await page.invoke('expedia.search_cruises', { destination });
    assert.equal(new URL(result.data.search_url).searchParams.get('destinations'), String(region), destination);
  }
});

test('the cruise parameter names the regions that work', async () => {
  const { description } = page.handlers['expedia.search_cruises'].params.properties.destination;
  assert.equal(cruiseDescriptor.params.properties.destination.description, description);
  const named = /^Cruise region: ([^.]+)\./.exec(description)[1].split(/, | or /);
  // Expedia writes Antarctic and Antarctica for one region.
  const known = Object.keys(cruiseRegions).join(' / ').split(' / ').filter(name => name !== 'Antarctic');
  assert.deepEqual(named, known.sort());
  const { result } = await page.invoke('expedia.search_cruises', { destination: named.join(', ') });
  assert.equal(result.success, true);
});

test('car times use the Expedia clock', async () => {
  for (const [time, expected] of [['00:00', '12AM'], ['0:30', '1230AM'], ['09:30', '0930AM'], ['12:00', '12PM'], ['13:00', '1PM'], ['14:30', '0230PM'], ['23:45', '1145PM']]) {
    for (const [argument, name, other] of [['pickup_time', 'PickUpTime', 'DropTime'], ['dropoff_time', 'DropTime', 'PickUpTime']]) {
      const { result } = await page.invoke('expedia.search_car_rentals', { ...car, [argument]: time });
      const query = new URL(result.data.search_url).searchParams;
      assert.deepEqual([query.get(name), query.get(other)], [expected, '11AM']);
    }
  }
});

test('arguments that Expedia cannot use are refused', async () => {
  const refusals = [
    ['search_flights', { ...flight, departure_date: '12/27/2022' }, 'dates'],
    ['search_flights', { ...flight, departure_date: '2022-02-30' }, 'dates'],
    ['search_flights', { ...flight, return_date: '2022-12-26' }, 'dates'],
    ['search_flights', { ...flight, return_date: 'soon' }, 'dates'],
    ['search_flights', { ...flight, origin: '  ' }, 'blank'],
    ['search_flights', { ...flight, destination: ' ' }, 'blank'],
    ['search_car_rentals', { ...car, dropoff_date: '2022-10-31' }, 'dates'],
    ['search_car_rentals', { ...car, pickup_time: '24:00' }, 'time'],
    ['search_car_rentals', { ...car, dropoff_time: '11AM' }, 'time'],
    ['search_car_rentals', { ...car, dropoff_date: car.pickup_date }, 'time'],
    ['search_car_rentals', { ...car, dropoff_date: car.pickup_date, pickup_time: '15:00', dropoff_time: undefined }, 'time'],
    ['search_car_rentals', { ...car, dropoff_date: car.pickup_date, pickup_time: '10:00', dropoff_time: '9:30' }, 'time'],
    ['search_packages', { ...trip, return_date: trip.departure_date }, 'dates'],
    ['search_packages', { ...trip, return_date: '2023-11-30' }, 'dates'],
    ['search_activities', { destination: 'NYC', end_date: '2022-12-24' }, 'dates'],
    ['search_activities', { destination: 'NYC', start_date: '2022-12-24', end_date: '2022-12-21' }, 'dates'],
    ['search_activities', { destination: 'NYC', region_id: '1&sort=x' }, 'region'],
    ['navigate_to_hotel', { ...hotel, check_out_date: undefined }, 'dates'],
    ['navigate_to_hotel', { ...hotel, check_in_date: undefined }, 'dates'],
    ['navigate_to_hotel', { ...hotel, check_out_date: hotel.check_in_date }, 'dates'],
    ['navigate_to_hotel', { ...hotel, region_id: 'paris' }, 'region'],
    ['search_cruises', { destination: 'Mediterranean' }, 'cruise-destination'],
    ['search_cruises', { destination: 'Alaska, Atlantis' }, 'cruise-destination'],
    ['search_cruises', { destination: ' ' }, 'cruise-destination'],
    ['search_cruises', { destination: ', and' }, 'cruise-destination'],
    ['search_cruises', { departure_month: '2026-13' }, 'month'],
    ['search_cruises', { departure_month: '12/2026' }, 'month']
  ];
  for (const [action, args, field] of refusals) {
    const given = JSON.parse(JSON.stringify(args));
    const { result, requests } = await page.invoke('expedia.' + action, given);
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(given));
    assert.equal(result.reason, 'expedia-invalid-' + field, JSON.stringify(given));
    assert.deepEqual(requests, []);
  }
  for (const args of [{ ...flight, adults: 7 }, { ...flight, cabin_class: 'suite' }, { origin: 'SEA' }]) {
    for (const tier of ['T1b', 'T1a']) {
      assert.equal((await page.run('expedia.search_flights', args, { tier })).result.code, 'RECIPE_SCHEMA_INVALID');
    }
  }
});
