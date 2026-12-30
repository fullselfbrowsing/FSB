import { regionCentroid, regionDisplayName, regionPlaceName, regionPosition, regionSpread } from './region-geo';

describe('region-geo', () => {
  it('falls back from a city label to its state, then its country', () => {
    expect(regionCentroid('US-CA/San Jose')).toEqual(regionCentroid('US-CA'));
    expect(regionCentroid('SG/Singapore')).toEqual(regionCentroid('SG'));
    expect(regionCentroid('AU-Victoria/Melbourne')).toEqual(regionCentroid('AU'));
  });

  it('prefers the server centroid and never places the floor buckets', () => {
    expect(regionPosition({ label: 'US-CA/San Jose', lat: 37.3, lon: -121.9 }))
      .toEqual({ lon: -121.9, lat: 37.3 });
    expect(regionPosition({ label: 'US-CA' })).toEqual(regionCentroid('US-CA'));
    expect(regionPosition({ label: 'Other', lat: 1, lon: 2 })).toBeNull();
    expect(regionPosition({ label: 'unknown' })).toBeNull();
    expect(regionPosition({ label: 'XX-Nowhere' })).toBeNull();
  });

  it('spreads a city tighter than a state, and a state tighter than a country', () => {
    expect(regionSpread('US-CA/San Jose')).toBeLessThan(regionSpread('US-CA'));
    expect(regionSpread('US-CA')).toBeLessThan(regionSpread('US'));
  });

  it('localizes countries without inferring a city for coarser regions', () => {
    const countries = new Intl.DisplayNames('en', { type: 'region' });
    expect(regionPlaceName('IN/Bengaluru', countries)).toBe('Bengaluru, India');
    expect(regionPlaceName('US-CA/San Jose', countries)).toBe('San Jose, CA, United States');
    expect(regionPlaceName('AU-New-South-Wales', countries)).toBe('New South Wales, Australia');
    expect(regionPlaceName('SG/Singapore', countries)).toBe('Singapore');
    expect(regionPlaceName('DE', new Intl.DisplayNames('fr', { type: 'region' }))).toBe('Allemagne');
    expect(regionPlaceName('invalid', countries)).toBe('invalid');
  });

  it('names a city before its region', () => {
    expect(regionDisplayName('US-CA/San Jose')).toBe('San Jose, US-CA');
    expect(regionDisplayName('SG/Singapore')).toBe('Singapore, SG');
    expect(regionDisplayName('US-CA')).toBe('US-CA');
  });
});
