import { describe, it, expect } from 'vitest';
import { parseHistoricalDataset, historicalGapCount, exportIsApproved } from '@/lib/research/dataset-import';

const record = { period_number:'20261118100050001', timestamp:'2026-11-18T00:00:30Z', digit:5, size:'big', color:'green,violet' };
describe('historical recovery rules', () => {
  it('accepts CSV including quoted dual colors and JSONL', () => {
    expect(parseHistoricalDataset('period_number,timestamp,digit,size,color\n20261118100050001,2026-11-18T00:00:30Z,5,big,"green,violet"', 'csv').records[0]?.result_number).toBe(5);
    expect(parseHistoricalDataset(JSON.stringify(record), 'jsonl').issues).toEqual([]);
  });
  it('rejects inconsistent periods and timestamps', () => {
    expect(parseHistoricalDataset(JSON.stringify({...record,timestamp:'2026-11-18T00:01:00Z'}),'jsonl').issues.length).toBe(1);
    expect(parseHistoricalDataset(JSON.stringify({...record,period_number:'20261118100050000'}),'jsonl').issues.length).toBe(1);
  });
  it('rejects invalid digits, size and color rather than fabricating outcomes', () => {
    for (const change of [{digit:10},{digit:''},{size:'small'},{color:'red'}]) expect(parseHistoricalDataset(JSON.stringify({...record,...change}),'jsonl').records.length).toBe(0);
  });
  it('deduplicates identical rows and rejects conflicting duplicates', () => {
    expect(parseHistoricalDataset(`${JSON.stringify(record)}\n${JSON.stringify(record)}`,'jsonl').duplicates).toBe(1);
    expect(parseHistoricalDataset(`${JSON.stringify(record)}\n${JSON.stringify({...record,digit:7,color:'green'})}`,'jsonl').issues.length).toBe(1);
  });
  it('counts only unique recovered slots strictly within the documented boundaries', () => {
    expect(historicalGapCount('20261117100052448','20261125100052408',[]).remaining).toBe(22999);
    expect(historicalGapCount('20261117100052448','20261125100052408',['20261118100050001','20261118100050001','20261125100052408']).remaining).toBe(22998);
  });
  it('blocks unverified exports even when their structure is valid', () => {
    expect(exportIsApproved('unverified')).toBeUndefined();
  });
});