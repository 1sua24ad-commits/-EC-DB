import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findLatestCatalogUrl } from '../scripts/scrapers/cactCz.js';

const dir = 'https://www.cact.cz/files/dokumenty';
const existsIn = (files) => async (url) => files.includes(url);

test('翌年の季のカタログの最新版を選ぶ', async () => {
  const files = [1, 2, 3, 4, 5].map((v) => `${dir}/2027/katalog-2027_v${v}.pdf`);
  const url = await findLatestCatalogUrl({ now: new Date('2026-12-23'), exists: existsIn(files) });
  assert.equal(url, `${dir}/2027/katalog-2027_v5.pdf`);
});

test('版番号が1つ抜けていても先の版を見つける', async () => {
  const files = [1, 3].map((v) => `${dir}/2027/katalog-2027_v${v}.pdf`);
  const url = await findLatestCatalogUrl({ now: new Date('2026-12-23'), exists: existsIn(files) });
  assert.equal(url, `${dir}/2027/katalog-2027_v3.pdf`);
});

test('翌年の季が無ければ今年の季を使う', async () => {
  const files = [`${dir}/2027/katalog-2027_v2.pdf`, `${dir}/2027/katalog-2027_v1.pdf`];
  const url = await findLatestCatalogUrl({ now: new Date('2027-03-01'), exists: existsIn(files) });
  assert.equal(url, `${dir}/2027/katalog-2027_v2.pdf`);
});

test('秋に新しい季が出たらそちらを優先する', async () => {
  const files = [`${dir}/2027/katalog-2027_v5.pdf`, `${dir}/2028/katalog-2028_v1.pdf`];
  const url = await findLatestCatalogUrl({ now: new Date('2027-10-01'), exists: existsIn(files) });
  assert.equal(url, `${dir}/2028/katalog-2028_v1.pdf`);
});

test('何も無ければ null', async () => {
  const url = await findLatestCatalogUrl({ now: new Date('2026-12-23'), exists: existsIn([]) });
  assert.equal(url, null);
});
