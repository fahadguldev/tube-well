import { describe, expect, it } from 'vitest';
import { matchScore } from './search';

const c = (name: string, phone = '') => ({ name, phone });

describe('customer search', () => {
  it('matches case-insensitively and by any word', () => {
    expect(matchScore(c('Ahmed Ali'), 'ahm')).toBeGreaterThan(0);
    expect(matchScore(c('Ahmed Ali'), 'ali')).toBeGreaterThan(0);
    expect(matchScore(c('Ahmed Ali'), 'ali ahm')).toBeGreaterThan(0);
    expect(matchScore(c('Ahmed Ali'), 'bilal')).toBe(0);
  });
  it('ranks names that start with the text first', () => {
    expect(matchScore(c('Ali Raza'), 'ali')).toBeGreaterThan(matchScore(c('Ahmed Ali'), 'ali'));
    expect(matchScore(c('Ahmed Ali'), 'ali')).toBeGreaterThan(matchScore(c('Khalid'), 'ali'));
  });
  it('finds Urdu names, ignoring vowel marks and letter variants', () => {
    expect(matchScore(c('محمد علی'), 'علی')).toBeGreaterThan(0);
    expect(matchScore(c('مُحَمَّد'), 'محمد')).toBeGreaterThan(0);
    expect(matchScore(c('علي'), 'علی')).toBeGreaterThan(0);
  });
  it('finds by phone digits', () => {
    expect(matchScore(c('Bilal', '0300 123 4567'), '1234')).toBeGreaterThan(0);
    expect(matchScore(c('Bilal', '0300 123 4567'), '99')).toBe(0);
  });
});
