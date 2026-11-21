import { describe, expect, it } from 'vitest';
import { csvRecords, parseCsv } from './csv.ts';

describe('parseCsv (RFC 4180)', () => {
  it('splits plain fields and both line-end styles', () => {
    expect(parseCsv('a,b\r\n1,2\n3,4\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('keeps commas, doubled quotes and line breaks inside quoted fields', () => {
    expect(parseCsv('"SL-8 R/B, ""OLD""",x\n"two\nlines",y')).toEqual([
      ['SL-8 R/B, "OLD"', 'x'],
      ['two\nlines', 'y'],
    ]);
  });

  it('keeps empty fields, including a trailing one', () => {
    expect(parseCsv('a,,c,\n')).toEqual([['a', '', 'c', '']]);
  });

  it('rejects an unterminated quote', () => {
    expect(() => parseCsv('"open,1\n')).toThrow(/inside a quoted field/);
  });
});

describe('csvRecords', () => {
  it('keys rows by the header and strips a byte-order mark', () => {
    expect(csvRecords('﻿NAME,ID\nISS,25544\n')).toEqual([{ NAME: 'ISS', ID: '25544' }]);
  });

  it('rejects a row with the wrong field count', () => {
    expect(() => csvRecords('A,B\n1\n')).toThrow(/row 2 has 1 fields/);
  });
});
