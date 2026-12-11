import { expect, test } from 'vitest';
import { hasUpcomingDate } from '../../../server/policy/futureDate';

const NOW = new Date('2026-12-08T12:00:00Z');
const sentDays = (d: number) => new Date(NOW.getTime() - d * 86400000).toISOString();
const up = (body: string, sentAgo = 3) => hasUpcomingDate(body, sentDays(sentAgo), NOW);

test('month name and day later than today is upcoming', () => {
  expect(up('Your flight departs December 14 at 7:40 AM.')).toBe(true);
  expect(up('Rent is due Dec 15.')).toBe(true);
  expect(up('Check-in is on the 14th of December.')).toBe(true);
  expect(up('Event: 20 December 2026, 6 PM')).toBe(true);
});
test('dates already passed are not upcoming', () => {
  expect(up('The sale ended December 2.')).toBe(false);
  expect(up('Your order shipped on Nov 20, 2026.')).toBe(false);
  expect(up('Your statement for November 30 is ready.')).toBe(false);
});
test('today counts as upcoming, yesterday does not', () => {
  expect(up('Your appointment is December 8 at 3 PM.')).toBe(true);
  expect(up('Your appointment was December 7 at 3 PM.')).toBe(false);
});
test('numeric and ISO dates', () => {
  expect(up('Due 12/20/2026.')).toBe(true);
  expect(up('Due 12/20.')).toBe(true);
  expect(up('Reservation: 2026-12-18')).toBe(true);
  expect(up('Invoice date 2026-11-02')).toBe(false);
  expect(up('Paid on 11/02/26')).toBe(false);
});
test('a year-less date earlier than the send date rolls to next year', () => {
  expect(hasUpcomingDate('Your trial ends January 5.', '2026-12-28T10:00:00Z', new Date('2026-12-30T12:00:00Z'))).toBe(true);
  expect(hasUpcomingDate('We met on January 5.', '2026-12-28T10:00:00Z', new Date('2026-12-30T12:00:00Z'))).toBe(true);
});
test('tomorrow and weekdays are measured from the send date', () => {
  expect(up('Your package arrives tomorrow.', 0)).toBe(true);
  expect(up('Your package arrives tomorrow.', 10)).toBe(false);
  expect(up('See you this Friday at noon.', 1)).toBe(true);
  expect(up('See you this Friday at noon.', 12)).toBe(false);
});
test('no date, no upcoming; far-future dates beyond a year are ignored', () => {
  expect(up('Thanks for being a customer.')).toBe(false);
  expect(up('Copyright 2031-01-01 Example Inc.')).toBe(false);
  expect(up('Call 555/12/34 for help')).toBe(false);
});

test('a year-less late-year date in early-year mail is last year, not upcoming', () => {
  expect(hasUpcomingDate('Statement for December 20 is ready', '2026-01-03T10:00:00Z', new Date('2026-01-05T12:00:00Z'))).toBe(false);
  expect(hasUpcomingDate('Your order of November 20 shipped', '2026-01-03T10:00:00Z', new Date('2026-01-05T12:00:00Z'))).toBe(false);
  expect(hasUpcomingDate('Your trial ends January 20', '2026-01-03T10:00:00Z', new Date('2026-01-05T12:00:00Z'))).toBe(true);
});
test('fractions, prices and the verb "may" are not dates', () => {
  expect(up('Mix 1/2 cup sugar with 3/4 cup flour.')).toBe(false);
  expect(up('Now $12/15 per month.')).toBe(false);
  expect(up('You may 5 times retry.')).toBe(false);
  expect(up('Registration closes May 20.')).toBe(true);
});
