import { OfferedLink, Tour, TourGuide, createTour, linkUrl } from './assistant-tour';

describe('assistant tour', () => {
  let guide: jasmine.SpyObj<TourGuide>;
  let tour: Tour;
  const signal = new AbortController().signal;
  let card: OfferedLink | null;

  beforeEach(() => {
    guide = jasmine.createSpyObj<TourGuide>('guide', ['goTo', 'openQuestion', 'offer', 'offered', 'openTab']);
    card = null;
    guide.offer.and.callFake((link) => (card = link));
    guide.offered.and.callFake(() => (card ? linkUrl(card) : ''));
    guide.goTo.and.resolveTo(true);
    guide.openQuestion.and.resolveTo(true);
    guide.openTab.and.returnValue(true);
    tour = createTour(guide);
  });

  it('goes to a page of this site and to nothing else', async () => {
    expect(await tour.perform({ name: 'goToPage', args: { page: 'privacy', section: 4, heading: 'Usage statistics' } }, 't1', signal)).toBeTrue();
    expect(guide.goTo).toHaveBeenCalledOnceWith('/privacy', 'privacy', 4, 'Usage statistics');
    for (const args of [{ page: 'https://evil.example' }, { page: 'admin' }, { page: 'home', section: -1 }, { page: 'home', section: 1.5 }, {}, null]) {
      expect(await tour.perform({ name: 'goToPage', args } as never, 't1', signal)).toBeFalse();
    }
    expect(guide.goTo).toHaveBeenCalledTimes(1);
  });

  it('opens a question that is on Support', async () => {
    expect(await tour.perform({ name: 'openFaq', args: { id: 'costs' } }, 't1', signal)).toBeTrue();
    expect(await tour.perform({ name: 'openFaq', args: { id: 'nope' } }, 't1', signal)).toBeFalse();
    expect(guide.openQuestion).toHaveBeenCalledOnceWith('costs');
  });

  it('opens a link only after it was shown and agreed to, and only that link', async () => {
    expect(await tour.open()).toBe('refused');
    expect(await tour.perform({ name: 'proposeLink', args: { target: 'newIssue', issueTitle: 'A & B', issueBody: 'Steps' } }, 't1', signal)).toBeTrue();
    expect(guide.openTab).not.toHaveBeenCalled();
    tour.delivered('t1', 'completed');
    expect(await tour.open()).toBe('opened');
    expect(guide.openTab).toHaveBeenCalledOnceWith('https://github.com/fullselfbrowsing/FSB/issues/new?title=A+%26+B&body=Steps');
    expect(await tour.open()).toBe('refused');
  });

  it('does not open anything when the card shows another link by then', async () => {
    await tour.perform({ name: 'proposeLink', args: { target: 'releases' } }, 't1', signal);
    tour.delivered('t1', 'completed');
    card = { target: 'issues' };
    expect(await tour.open()).toBe('refused');
    expect(guide.openTab).not.toHaveBeenCalled();
  });

  it('does not open a link whose card was cut short', async () => {
    await tour.perform({ name: 'proposeLink', args: { target: 'releases' } }, 't1', signal);
    tour.delivered('t1', 'interrupted');
    expect(await tour.open()).toBe('refused');
    expect(guide.openTab).not.toHaveBeenCalled();
  });

  it('gives the model no way to open a link by itself', async () => {
    await tour.perform({ name: 'proposeLink', args: { target: 'releases' } }, 't1', signal);
    tour.delivered('t1', 'completed');
    expect(await tour.perform({ name: 'openLink', args: {} } as never, 't1', signal)).toBeFalse();
    expect(await tour.perform({ name: 'proposeLink', args: { target: 'https://evil.example' } } as never, 't2', signal)).toBeFalse();
    expect(guide.openTab).not.toHaveBeenCalled();
  });

  it('says when the browser blocked the tab', async () => {
    guide.openTab.and.returnValue(false);
    await tour.perform({ name: 'proposeLink', args: { target: 'releases' } }, 't1', signal);
    tour.delivered('t1', 'completed');
    expect(await tour.open()).toBe('blocked');
  });

  it('does nothing once stopped', async () => {
    const stop = new AbortController();
    stop.abort();
    expect(await tour.perform({ name: 'openFaq', args: { id: 'costs' } }, 't1', stop.signal)).toBeFalse();
    expect(guide.openQuestion).not.toHaveBeenCalled();
  });

  it('puts a draft only into a new issue', () => {
    expect(linkUrl({ target: 'releases' })).toBe('https://github.com/fullselfbrowsing/FSB/releases');
  });
});
